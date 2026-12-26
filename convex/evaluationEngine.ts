import { ConvexError, getDocumentSize, type Infer, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./functions";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { recordAlert } from "./alerts";
import { checkTrigger, judgeModel } from "./autoScoring";
import { noteDroppedFeedback } from "./setupHealth";
import { roleCanAnnotate, roleCanChange } from "./memberRoles";
import { redactComment } from "../src/lib/comment-redaction";

type Identity = { subject: string; tokenIdentifier: string };

function organizationId(identity: Identity) {
  const value = identity as Identity & { orgId?: unknown; org_id?: unknown };
  return typeof value.orgId === "string" ? value.orgId : typeof value.org_id === "string" ? value.org_id : undefined;
}

function canAccess(project: Doc<"projects">, identity: Identity) {
  const orgId = organizationId(identity);
  return Boolean((orgId && project.clerkOrgId === orgId) || project.clerkUserId === identity.subject);
}
function canAccessDataset(dataset: Doc<"datasets">, identity: { subject: string }) {
  return dataset.access !== "restricted" || dataset.createdBy === identity.subject || Boolean(dataset.allowedUserIds?.includes(identity.subject));
}

/** Test set rows can be large, and one query may read 16 MB. */
const MAX_ROW_BYTES = 10_000_000;

/**
 * Leaves out results and scores on test sets the person may not open, because an explanation can quote the row it is
 * about. Rows are only looked up when the project has such a set. Past the limit, what was not looked up is left out.
 * `alreadyRead` is what the query read besides these rows, in bytes.
 */
export async function readableResults<Row extends { projectId: Id<"projects">; datasetItemId?: Id<"datasetItems"> }>(ctx: QueryCtx, rows: Row[], identity: { subject: string }, alreadyRead = 0) {
  const first = rows.find((row) => row.datasetItemId);
  if (!first) return rows;
  const datasets = await ctx.db.query("datasets").withIndex("by_projectId", (q) => q.eq("projectId", first.projectId)).collect();
  const open = new Set(datasets.filter((dataset) => canAccessDataset(dataset, identity)).map((dataset) => dataset._id));
  if (open.size === datasets.length) return rows;
  const readable = new Map<string, boolean>();
  let bytes = alreadyRead + rows.reduce((sum, row) => sum + getDocumentSize(row), 0);
  for (const { datasetItemId } of rows) {
    if (!datasetItemId || readable.has(datasetItemId) || bytes > MAX_ROW_BYTES) continue;
    const item = await ctx.db.get(datasetItemId);
    if (item) bytes += getDocumentSize(item);
    readable.set(datasetItemId, item !== null && open.has(item.datasetId));
  }
  return rows.filter((row) => !row.datasetItemId || readable.get(row.datasetItemId));
}

async function mayOpenSuite(ctx: QueryCtx, suiteId: Id<"evaluationSuites">, identity: Identity) {
  const suite = await ctx.db.get(suiteId);
  const dataset = suite && await ctx.db.get(suite.datasetId);
  return Boolean(dataset && canAccessDataset(dataset, identity));
}

// Read-only, so both a query and a mutation context satisfy it.
async function readSuiteGate(ctx: QueryCtx, projectId: Id<"projects">, suiteId: Id<"evaluationSuites">, jobId: Id<"evaluationJobs">) {
  const suite = await ctx.db.get(suiteId);
  const job = await ctx.db.get(jobId);
  if (!suite || suite.projectId !== projectId || !job || job.projectId !== projectId || job.suiteId !== suiteId) throw new Error("Regression suite or job not found");
  const results = await ctx.db.query("evaluationResults").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).collect();
  const completed = results.filter((result) => result.status !== "skipped");
  const passed = completed.filter((result) => result.status === "passed").length;
  const numeric = completed.map((result) => typeof result.value === "number" ? result.value : null).filter((value: number | null): value is number => value !== null);
  const passRate = completed.length ? passed / completed.length : 0;
  const averageScore = numeric.length ? numeric.reduce((sum: number, value: number) => sum + value, 0) / numeric.length : null;
  const regressionRate = completed.length ? (completed.length - passed) / completed.length : 1;
  const failures: string[] = [];
  if (suite.minScore !== undefined && (averageScore === null || averageScore < suite.minScore)) failures.push(`average score ${averageScore === null ? "unavailable" : averageScore.toFixed(3)} is below ${suite.minScore}`);
  if (suite.maxRegressionRate !== undefined && regressionRate > suite.maxRegressionRate) failures.push(`regression rate ${regressionRate.toFixed(3)} exceeds ${suite.maxRegressionRate}`);
  return { suiteId, jobId, sampleCount: completed.length, passRate, averageScore, regressionRate, passed: failures.length === 0 && completed.length > 0, failures };
}

async function getProject(ctx: { auth: { getUserIdentity: () => Promise<Identity | null> }; db: { get: (table: "projects", id: Id<"projects">) => Promise<Doc<"projects"> | null> } }, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthorized");
  const project = await ctx.db.get("projects", projectId);
  if (!project || !canAccess(project, identity)) throw new Error("Project not found or access denied");
  return { identity, project };
}

export const overview = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return null;
    const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).take(100);
    // Suites and runs of a test set the person may not open are left out: a run carries its prompt.
    const datasets = await ctx.db.query("datasets").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).collect();
    const closed = new Set(datasets.filter((dataset) => !canAccessDataset(dataset, identity)).map((dataset) => dataset._id));
    const suites = (await ctx.db.query("evaluationSuites").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).take(100)).filter((suite) => !closed.has(suite.datasetId));
    const allJobs = await ctx.db.query("evaluationJobs").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).order("desc").take(50);
    const jobSuites = await Promise.all(allJobs.map((job) => (closed.size && job.suiteId ? ctx.db.get(job.suiteId) : null)));
    const jobs = allJobs.filter((_, index) => { const suite = jobSuites[index]; return !suite || !closed.has(suite.datasetId); });
    const monitors = await ctx.db.query("evaluationMonitors").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).take(100);
    const annotations = await ctx.db.query("annotations").withIndex("by_projectId_and_status", (q) => q.eq("projectId", args.projectId).eq("status", "queued")).take(200);
    const results = await ctx.db.query("evaluationResults").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).order("desc").take(200);
    const passed = results.filter((result) => result.status === "passed").length;
    return {
      evaluatorCount: evaluators.length,
      activeEvaluatorCount: evaluators.filter((evaluator) => evaluator.active).length,
      suiteCount: suites.length,
      jobCount: jobs.length,
      monitorCount: monitors.filter((monitor) => monitor.active).length,
      reviewCount: annotations.length,
      resultCount: results.length,
      passRate: results.length ? passed / results.length : null,
      recentJobs: jobs.slice(0, 8),
      recentResults: await readableResults(ctx, results.slice(0, 20), identity, [...allJobs, ...results].reduce((sum, row) => sum + getDocumentSize(row), 0)),
      recentMonitors: monitors.slice(0, 20),
      recentSuites: suites.slice(0, 20),
    };
  },
});

export const traceQuality = query({
  args: { projectId: v.id("projects"), traceId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return null;
    const scores = await ctx.db.query("scores").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", args.projectId).eq("traceId", args.traceId)).order("desc").take(100);
    const results = await ctx.db.query("evaluationResults").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", args.projectId).eq("traceId", args.traceId)).order("desc").take(100);
    const feedback = await ctx.db.query("evaluationFeedback").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", args.projectId).eq("traceId", args.traceId)).order("desc").take(20);
    return { scores, results, feedback };
  },
});

export const results = query({
  args: { projectId: v.id("projects"), jobId: v.optional(v.id("evaluationJobs")), traceId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return [];
    const { jobId, traceId } = args;
    const table = ctx.db.query("evaluationResults");
    const indexed = traceId
      ? table.withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", args.projectId).eq("traceId", traceId))
      : jobId
        ? table.withIndex("by_jobId", (q) => q.eq("jobId", jobId))
        : table.withIndex("by_projectId", (q) => q.eq("projectId", args.projectId));
    const rows = await indexed.order("desc").take(500);
    // The job index is not project-scoped, so keep the project check on every row.
    return readableResults(ctx, rows.filter((row) => row.projectId === args.projectId && (!jobId || row.jobId === jobId)), identity);
  },
});

export const queueTraceForReview = mutation({
  args: { projectId: v.id("projects"), traceId: v.string(), spanId: v.optional(v.string()), label: v.optional(v.string()), notes: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { identity, project } = await getProject(ctx, args.projectId);
    if (!roleCanAnnotate(project, identity)) throw new Error("Annotator access required");
    if (!args.traceId.trim()) throw new Error("Trace ID is required");
    const existing = await ctx.db.query("annotations").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", args.projectId).eq("traceId", args.traceId.trim())).first();
    if (existing) return existing._id;
    return ctx.db.insert("annotations", { projectId: args.projectId, traceId: args.traceId.trim(), spanId: args.spanId?.trim() || undefined, status: "queued", label: args.label?.trim() || "manual_review", notes: args.notes?.trim(), createdBy: identity.subject, createdAt: Date.now(), queuedAt: Date.now() });
  },
});

export const createEvaluator = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    type: v.union(v.literal("code"), v.literal("llm_judge")),
    criteria: v.string(),
    target: v.union(v.literal("trace"), v.literal("span"), v.literal("dataset_item")),
    scoreType: v.union(v.literal("boolean"), v.literal("numeric"), v.literal("categorical"), v.literal("text")),
    prompt: v.optional(v.string()),
    model: v.optional(v.string()),
    rule: v.optional(v.string()),
    categories: v.optional(v.array(v.string())),
    minScore: v.optional(v.number()),
    maxScore: v.optional(v.number()),
    sampleRate: v.number(),
    enabledOnline: v.boolean(),
    trigger: v.optional(v.object({ when: v.union(v.literal("every"), v.literal("failed"), v.literal("run_end")), modelContains: v.optional(v.string()), dailyLimit: v.optional(v.number()) })),
    template: v.optional(v.union(v.literal("groundedness"), v.literal("toxicity"), v.literal("pii"), v.literal("jailbreak"), v.literal("prompt_injection"), v.literal("policy"), v.literal("looks_wrong"))),
  },
  handler: async (ctx, args) => {
    const { identity, project } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    const triggerProblem = checkTrigger(args.trigger);
    if (triggerProblem) throw new Error(triggerProblem);
    if (args.type === "llm_judge" && !judgeModel(args.model)) throw new Error("Pick one of the approved judge models");
    const name = args.name.trim();
    const criteria = args.criteria.trim();
    if (!name || !criteria) throw new Error("Evaluator name and criteria are required");
    if (!Number.isFinite(args.sampleRate) || args.sampleRate < 0 || args.sampleRate > 1) throw new Error("Sample rate must be between 0 and 1");
    const duplicate = await ctx.db.query("evaluators").withIndex("by_projectId_and_name", (q) => q.eq("projectId", args.projectId).eq("name", name)).first();
    if (duplicate) throw new Error("An evaluator with this name already exists");
    const now = Date.now();
    const evaluatorId = await ctx.db.insert("evaluators", { projectId: args.projectId, name, type: args.type, criteria, active: true, createdBy: identity.subject, createdAt: now, updatedAt: now });
    await ctx.db.insert("evaluatorVersions", {
      projectId: args.projectId,
      evaluatorId,
      version: 1,
      config: { target: args.target, scoreType: args.scoreType, prompt: args.prompt?.trim() || undefined, model: args.model?.trim() || undefined, rule: args.rule?.trim() || undefined, categories: args.categories, minScore: args.minScore, maxScore: args.maxScore, sampleRate: args.sampleRate, enabledOnline: args.enabledOnline, trigger: args.enabledOnline ? args.trigger : undefined, template: args.template },
      createdBy: identity.subject,
      createdAt: now,
    });
    return evaluatorId;
  },
});

export const createSuite = mutation({
  args: { projectId: v.id("projects"), name: v.string(), description: v.optional(v.string()), datasetId: v.id("datasets"), evaluatorIds: v.array(v.id("evaluators")), minScore: v.optional(v.number()), maxRegressionRate: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { identity, project } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    const dataset = await ctx.db.get(args.datasetId);
    if (!dataset || dataset.projectId !== args.projectId || !canAccessDataset(dataset, identity)) throw new Error("Dataset not found or access denied");
    if (!args.name.trim() || args.evaluatorIds.length === 0) throw new Error("A suite needs a name and at least one evaluator");
    if (args.evaluatorIds.length > 100) throw new Error("A suite can have at most 100 evaluators");
    for (const evaluatorId of args.evaluatorIds) {
      const evaluator = await ctx.db.get(evaluatorId);
      if (!evaluator || evaluator.projectId !== args.projectId) throw new Error("Evaluator not found");
    }
    const now = Date.now();
    return ctx.db.insert("evaluationSuites", { projectId: args.projectId, name: args.name.trim(), description: args.description?.trim() || undefined, datasetId: args.datasetId, evaluatorIds: args.evaluatorIds, minScore: args.minScore, maxRegressionRate: args.maxRegressionRate, active: true, createdBy: identity.subject, createdAt: now, updatedAt: now });
  },
});

export const createJob = mutation({
  args: { projectId: v.id("projects"), suiteId: v.optional(v.id("evaluationSuites")), mode: v.union(v.literal("online"), v.literal("offline"), v.literal("preview")), traceId: v.optional(v.string()), prompt: v.optional(v.string()), model: v.optional(v.string()), promptVersionId: v.optional(v.id("promptVersions")), itemCount: v.number() },
  handler: async (ctx, args) => {
    const { identity, project } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    if (args.itemCount < 0) throw new Error("Item count cannot be negative");
    if (args.suiteId) {
      const suite = await ctx.db.get(args.suiteId);
      const dataset = suite && await ctx.db.get(suite.datasetId);
      if (!suite || suite.projectId !== args.projectId || !dataset || !canAccessDataset(dataset, identity)) throw new Error("Evaluation suite not found");
    }
    if (args.promptVersionId) {
      const version = await ctx.db.get(args.promptVersionId);
      if (!version || version.projectId !== args.projectId) throw new Error("Prompt version not found");
    }
    return ctx.db.insert("evaluationJobs", { projectId: args.projectId, suiteId: args.suiteId, mode: args.mode, status: "queued", traceId: args.traceId?.trim() || undefined, prompt: args.prompt?.trim() || undefined, model: args.model?.trim() || undefined, promptVersionId: args.promptVersionId, itemCount: Math.floor(args.itemCount), completedCount: 0, failedCount: 0, createdBy: identity.subject, createdAt: Date.now() });
  },
});

export const suiteGate = query({
  args: { projectId: v.id("projects"), suiteId: v.id("evaluationSuites"), jobId: v.id("evaluationJobs") },
  handler: async (ctx, args) => {
    const { identity } = await getProject(ctx, args.projectId);
    if (!(await mayOpenSuite(ctx, args.suiteId, identity))) return null;
    return readSuiteGate(ctx, args.projectId, args.suiteId, args.jobId);
  },
});

export const promotePromptVersionIfGatePassed = mutation({
  args: { projectId: v.id("projects"), suiteId: v.id("evaluationSuites"), jobId: v.id("evaluationJobs"), promptVersionId: v.id("promptVersions"), environment: v.union(v.literal("development"), v.literal("staging"), v.literal("production")) },
  handler: async (ctx, args) => {
    const { project, identity } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    if (!(await mayOpenSuite(ctx, args.suiteId, identity))) throw new Error("Regression suite or job not found");
    const gate = await readSuiteGate(ctx, args.projectId, args.suiteId, args.jobId);
    if (!gate.passed) throw new Error(`Release gate failed: ${gate.failures.join("; ") || "no completed results"}`);
    const version = await ctx.db.get(args.promptVersionId);
    if (!version || version.projectId !== args.projectId) throw new Error("Prompt version not found");
    const labels = version.labels.filter((label: string) => !["development", "staging", "production"].includes(label));
    await ctx.db.patch(args.promptVersionId, { labels: [...labels, args.environment] });
    return { promoted: true, gate };
  },
});

export const getOfflineBundle = query({
  args: { projectId: v.id("projects"), jobId: v.id("evaluationJobs") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return null;
    const job = await ctx.db.get(args.jobId);
    if (!job || job.projectId !== args.projectId || job.mode === "online" || !job.suiteId) return null;
    const suite = await ctx.db.get(job.suiteId);
    if (!suite || suite.projectId !== args.projectId) return null;
    const dataset = await ctx.db.get(suite.datasetId);
    if (!dataset || !canAccessDataset(dataset, identity)) return null;
    const items = await ctx.db.query("datasetItems").withIndex("by_datasetId", (q) => q.eq("datasetId", suite.datasetId)).order("asc").take(1000);
    const evaluators = await Promise.all(suite.evaluatorIds.map(async (evaluatorId) => {
      const evaluator = await ctx.db.get(evaluatorId);
      if (evaluator?.projectId !== args.projectId) return null;
      const version = evaluator ? await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluatorId)).order("desc").first() : null;
      return evaluator && version ? { evaluator, version } : null;
    }));
    return { job, suite, items, evaluators: evaluators.filter((item): item is NonNullable<typeof item> => item !== null) };
  },
});

/** A test set waits at most about ten minutes for one graded answer (two model calls), so a longer silence means its server is gone. */
const JOB_STALL_MS = 15 * 60_000;

/** Fails a running test set that recorded no result since the last look, for example because the server restarted. */
export const failStalledJob = internalMutation({
  args: { jobId: v.id("evaluationJobs"), completedCount: v.number() },
  handler: async (ctx, args) => {
    const job = await ctx.db.get(args.jobId);
    if (!job || job.status !== "running") return;
    if (job.completedCount > args.completedCount) {
      await ctx.scheduler.runAfter(JOB_STALL_MS, internal.evaluationEngine.failStalledJob, { jobId: job._id, completedCount: job.completedCount });
      return;
    }
    await ctx.db.patch(job._id, { status: "failed", error: "The run stopped before it finished. Start the test set again.", completedAt: Date.now() });
  },
});

export const setJobStatus = mutation({
  args: { projectId: v.id("projects"), jobId: v.id("evaluationJobs"), status: v.union(v.literal("queued"), v.literal("running"), v.literal("completed"), v.literal("partial"), v.literal("failed"), v.literal("cancelled")), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { project, identity } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    const job = await ctx.db.get(args.jobId);
    if (!job || job.projectId !== args.projectId) throw new Error("Evaluation job not found");
    if (job.suiteId && !(await mayOpenSuite(ctx, job.suiteId, identity))) throw new Error("Evaluation job not found");
    await ctx.db.patch(args.jobId, { status: args.status, error: args.error?.slice(0, 2000), completedAt: ["completed", "partial", "failed", "cancelled"].includes(args.status) ? Date.now() : undefined });
    if (args.status === "running") await ctx.scheduler.runAfter(JOB_STALL_MS, internal.evaluationEngine.failStalledJob, { jobId: args.jobId, completedCount: job.completedCount });
  },
});

export const recordOfflineResult = mutation({
  args: { projectId: v.id("projects"), jobId: v.id("evaluationJobs"), evaluatorId: v.id("evaluators"), evaluatorVersion: v.number(), datasetItemId: v.id("datasetItems"), value: v.union(v.number(), v.boolean(), v.string()), dataType: v.union(v.literal("boolean"), v.literal("numeric"), v.literal("categorical"), v.literal("text")), status: v.union(v.literal("passed"), v.literal("failed"), v.literal("error"), v.literal("skipped")), explanation: v.optional(v.string()), latencyMs: v.optional(v.number()), costUsd: v.optional(v.number()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { project, identity } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    const job = await ctx.db.get(args.jobId);
    const item = await ctx.db.get(args.datasetItemId);
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!job || job.projectId !== args.projectId || !item || item.projectId !== args.projectId || !evaluator || evaluator.projectId !== args.projectId) throw new Error("Offline evaluation reference not found");
    const dataset = await ctx.db.get(item.datasetId);
    const suite = job.suiteId ? await ctx.db.get(job.suiteId) : null;
    // A result counts toward its run's release gate, so its row has to come from that run's own test set.
    if (!dataset || !canAccessDataset(dataset, identity) || (job.suiteId && suite?.datasetId !== item.datasetId)) throw new Error("Offline evaluation reference not found");
    const resultId = await ctx.db.insert("evaluationResults", { projectId: args.projectId, jobId: args.jobId, evaluatorId: args.evaluatorId, evaluatorVersion: args.evaluatorVersion, datasetItemId: args.datasetItemId, value: args.value, dataType: args.dataType, status: args.status, explanation: args.explanation?.slice(0, 4000), latencyMs: args.latencyMs, costUsd: args.costUsd, error: args.error?.slice(0, 2000), createdAt: Date.now() });
    await ctx.db.insert("scores", { projectId: args.projectId, datasetItemId: args.datasetItemId, name: evaluator.name, value: args.value, dataType: args.dataType, source: evaluator.type === "llm_judge" ? "llm" : "code", comment: args.explanation?.slice(0, 4000), createdBy: "system", createdAt: Date.now() });
    await ctx.db.patch(args.jobId, { completedCount: job.completedCount + 1, failedCount: job.failedCount + (args.status === "failed" || args.status === "error" ? 1 : 0) });
    return resultId;
  },
});

export const createMonitor = mutation({
  args: { projectId: v.id("projects"), name: v.string(), evaluatorId: v.optional(v.id("evaluators")), scoreName: v.string(), aggregation: v.union(v.literal("failure_rate"), v.literal("average"), v.literal("count"), v.literal("categorical_rate")), threshold: v.number(), recoveryThreshold: v.optional(v.number()), windowMinutes: v.number(), minSamples: v.number(), severity: v.union(v.literal("info"), v.literal("warning"), v.literal("critical")), groupBy: v.optional(v.union(v.literal("model"), v.literal("prompt_version"), v.literal("environment"), v.literal("tag"))) },
  handler: async (ctx, args) => {
    const { identity, project } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    if (!args.name.trim() || !args.scoreName.trim()) throw new Error("Monitor name and score are required");
    const evaluator = args.evaluatorId ? await ctx.db.get(args.evaluatorId) : null;
    if (args.evaluatorId && evaluator?.projectId !== args.projectId) throw new Error("Evaluator not found");
    if (args.windowMinutes <= 0 || args.minSamples < 1) throw new Error("Monitor window and sample count must be positive");
    const now = Date.now();
    return ctx.db.insert("evaluationMonitors", { ...args, name: args.name.trim(), scoreName: args.scoreName.trim(), active: true, createdBy: identity.subject, createdAt: now, updatedAt: now });
  },
});

export const listMonitors = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return [];
    return ctx.db.query("evaluationMonitors").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).order("desc").take(100);
  },
});

export const setMonitorActive = mutation({
  args: { projectId: v.id("projects"), monitorId: v.id("evaluationMonitors"), active: v.boolean() },
  handler: async (ctx, args) => {
    const { project, identity } = await getProject(ctx, args.projectId);
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    const monitor = await ctx.db.get(args.monitorId);
    if (!monitor || monitor.projectId !== args.projectId) throw new Error("Monitor not found");
    await ctx.db.patch(args.monitorId, { active: args.active, updatedAt: Date.now() });
  },
});

async function projectHasRun(ctx: QueryCtx, projectId: Id<"projects">, traceId: string) {
  return (await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", traceId)).first()) !== null;
}

function assertScoreValue(dataType: "numeric" | "boolean" | "categorical" | "text", value: number | boolean | string) {
  if (dataType === "numeric" && (typeof value !== "number" || !Number.isFinite(value))) throw new Error("Score value does not match dataType");
  if (dataType === "boolean" && typeof value !== "boolean") throw new Error("Score value does not match dataType");
  if ((dataType === "categorical" || dataType === "text") && (typeof value !== "string" || !value.trim() || value.length > 1000)) throw new Error("Score value does not match dataType");
}

export const recordFeedback = mutation({
  args: { projectId: v.id("projects"), traceId: v.string(), spanId: v.optional(v.string()), kind: v.union(v.literal("thumb"), v.literal("star"), v.literal("text")), value: v.union(v.number(), v.boolean(), v.string()), scoreName: v.optional(v.string()), reason: v.optional(v.string()), comment: v.optional(v.string()), endUserId: v.optional(v.string()), dedupeKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { project, identity } = await getProject(ctx, args.projectId);
    if (!roleCanAnnotate(project, identity)) throw new Error("Annotator access required");
    if (!args.traceId.trim()) throw new Error("Trace ID is required");
    if (!(await projectHasRun(ctx, args.projectId, args.traceId.trim()))) throw new Error("Run not found in this project");
    assertScoreValue(args.kind === "thumb" ? "boolean" : args.kind === "star" ? "numeric" : "text", args.value);
    const dedupeKey = args.dedupeKey?.trim();
    if (dedupeKey) {
      const existing = await ctx.db.query("evaluationFeedback").withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", dedupeKey)).filter((q) => q.eq(q.field("projectId"), args.projectId)).first();
      if (existing) return existing._id;
    }
    const feedbackId = await ctx.db.insert("evaluationFeedback", { ...args, traceId: args.traceId.trim(), spanId: args.spanId?.trim() || undefined, reason: args.reason?.trim() || undefined, comment: args.comment?.trim() || undefined, endUserId: args.endUserId?.trim() || undefined, dedupeKey: args.dedupeKey?.trim() || undefined, createdAt: Date.now() });
    await ctx.db.insert("scores", { projectId: args.projectId, traceId: args.traceId.trim(), spanId: args.spanId?.trim() || undefined, name: args.scoreName?.trim() || (args.kind === "thumb" ? "user_thumbs" : args.kind === "star" ? "user_rating" : "user_feedback"), value: args.value, dataType: args.kind === "thumb" ? "boolean" : args.kind === "star" ? "numeric" : "text", source: "user", comment: args.comment?.trim() || args.reason?.trim() || undefined, createdBy: args.endUserId?.trim() || "user", createdAt: Date.now() });
    return feedbackId;
  },
});

const apiFeedbackFields = { projectId: v.id("projects"), traceId: v.string(), spanId: v.optional(v.string()), kind: v.union(v.literal("thumb"), v.literal("star"), v.literal("text")), value: v.union(v.number(), v.boolean(), v.string()), dataType: v.optional(v.union(v.literal("numeric"), v.literal("boolean"), v.literal("categorical"), v.literal("text"))), scoreName: v.optional(v.string()), reason: v.optional(v.string()), comment: v.optional(v.string()), endUserId: v.optional(v.string()), dedupeKey: v.optional(v.string()) };
const apiFeedbackArgs = v.object(apiFeedbackFields);

const apiFeedbackType = (args: Infer<typeof apiFeedbackArgs>) => args.dataType ?? (args.kind === "thumb" ? "boolean" : args.kind === "star" ? "numeric" : "text");

/** Saves feedback for a run that is stored. `sentAt` is when it was sent, so results that waited for their run keep their order. */
async function saveApiFeedback(ctx: MutationCtx, args: Infer<typeof apiFeedbackArgs>, sentAt: number): Promise<Id<"evaluationFeedback">> {
  const traceId = args.traceId.trim();
  const dedupeKey = args.dedupeKey?.trim();
  if (dedupeKey) {
    const existing = await ctx.db.query("evaluationFeedback").withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", dedupeKey)).filter((q) => q.eq(q.field("projectId"), args.projectId)).first();
    if (existing) return existing._id;
  }
  const feedbackId = await ctx.db.insert("evaluationFeedback", { projectId: args.projectId, traceId, spanId: args.spanId?.trim() || undefined, kind: args.kind, value: args.value, reason: args.reason?.trim() || undefined, comment: args.comment?.trim() || undefined, endUserId: args.endUserId?.trim() || undefined, dedupeKey: dedupeKey || undefined, createdAt: sentAt });
  await ctx.db.insert("scores", { projectId: args.projectId, traceId, spanId: args.spanId?.trim() || undefined, name: args.scoreName?.trim() || (args.kind === "thumb" ? "user_thumbs" : args.kind === "star" ? "user_rating" : "user_feedback"), value: args.value, dataType: apiFeedbackType(args), source: "user", comment: args.comment?.trim() || args.reason?.trim() || undefined, createdBy: args.endUserId?.trim() || "api", createdAt: sentAt });
  return feedbackId;
}

/**
 * An agent can score its own run before the run is stored, because its steps are sent in the background.
 * Such feedback is tried again after each of these waits (about a day in total) and dropped if the run never arrives.
 */
export const EARLY_FEEDBACK_WAITS_MS = [5_000, 30_000, 5 * 60_000, 60 * 60_000, 23 * 60 * 60_000];

/** Two writes to the same row at once make one of them start over, so a burst from many agents needs many rows. */
export const WAITING_SHARDS = 50;
const WAITING_PER_SHARD = 20;
/** How much feedback of one project can wait for its runs at the same time. */
export const MAX_WAITING_FEEDBACK = WAITING_SHARDS * WAITING_PER_SHARD;

const waitingRow = (ctx: QueryCtx, projectId: Id<"projects">, shard: number) =>
  ctx.db.query("waitingFeedback").withIndex("by_projectId_and_shard", (q) => q.eq("projectId", projectId).eq("shard", shard)).unique();

/** Takes a place for one waiting item and returns its shard, or null when the project has none left. */
async function takeWaitingPlace(ctx: MutationCtx, projectId: Id<"projects">): Promise<number | null> {
  const start = Math.floor(Math.random() * WAITING_SHARDS);
  for (let step = 0; step < WAITING_SHARDS; step++) {
    const shard = (start + step) % WAITING_SHARDS;
    const row = await waitingRow(ctx, projectId, shard);
    if (!row) await ctx.db.insert("waitingFeedback", { projectId, shard, count: 1 });
    else if (row.count < WAITING_PER_SHARD) await ctx.db.patch(row._id, { count: row.count + 1 });
    else continue;
    return shard;
  }
  return null;
}

async function freeWaitingPlace(ctx: MutationCtx, projectId: Id<"projects">, shard: number) {
  const row = await waitingRow(ctx, projectId, shard);
  if (row) await ctx.db.patch(row._id, { count: Math.max(0, row.count - 1) });
}

const FEEDBACK_TEXT_LIMITS = { traceId: 200, spanId: 200, scoreName: 200, endUserId: 200, dedupeKey: 500, reason: 10_000, comment: 10_000 } as const;

function assertFeedbackLengths(args: Infer<typeof apiFeedbackArgs>) {
  for (const [field, limit] of Object.entries(FEEDBACK_TEXT_LIMITS)) {
    const text = args[field as keyof typeof FEEDBACK_TEXT_LIMITS];
    // The API calls the score name "name".
    if (text && text.length > limit) throw new ConvexError({ status: 422, message: `${field === "scoreName" ? "name" : field} can have at most ${limit.toLocaleString("en-US")} characters` });
  }
}

/** Feedback is text from people and models. A category is a label that scores are grouped by, so it stays as it is. */
function hidePrivateText(project: Doc<"projects">, args: Infer<typeof apiFeedbackArgs>): Infer<typeof apiFeedbackArgs> {
  const hide = <T>(value: T) => typeof value === "string" ? redactComment(value, project) : value;
  return { ...args, value: args.dataType === "categorical" ? args.value : hide(args.value), reason: hide(args.reason), comment: hide(args.comment) };
}

/** Returns the feedback id, or null when the run is not stored yet and the feedback waits for it. */
export const recordApiFeedback = mutation({
  args: { ...apiFeedbackFields, internalSecret: v.string() },
  handler: async (ctx, { internalSecret, ...args }): Promise<Id<"evaluationFeedback"> | null> => {
    if (!process.env.EVALUATION_INTERNAL_SECRET || internalSecret !== process.env.EVALUATION_INTERNAL_SECRET) throw new Error("Unauthorized");
    const project = await ctx.db.get(args.projectId);
    if (!project) throw new Error("Project not found");
    if (!args.traceId.trim()) throw new Error("Trace ID is required");
    assertFeedbackLengths(args);
    assertScoreValue(apiFeedbackType(args), args.value);
    const feedback = hidePrivateText(project, args);
    const sentAt = Date.now();
    if (await projectHasRun(ctx, args.projectId, args.traceId.trim())) return saveApiFeedback(ctx, feedback, sentAt);
    const shard = await takeWaitingPlace(ctx, args.projectId);
    if (shard === null) throw new ConvexError({ status: 429, message: `No run with this traceId is stored, and ${MAX_WAITING_FEEDBACK.toLocaleString("en-US")} other scores or feedback of this project already wait for their runs. Check the traceId, or send this again once the run is stored.` });
    await ctx.scheduler.runAfter(EARLY_FEEDBACK_WAITS_MS[0]!, internal.evaluationEngine.saveEarlyFeedback, { feedback, sentAt, attempt: 0, shard });
    return null;
  },
});

export const saveEarlyFeedback = internalMutation({
  args: { feedback: apiFeedbackArgs, sentAt: v.number(), attempt: v.number(), shard: v.number() },
  handler: async (ctx, { feedback, sentAt, attempt, shard }): Promise<null> => {
    const project = await ctx.db.get(feedback.projectId);
    if (!project) return null;
    if (await projectHasRun(ctx, feedback.projectId, feedback.traceId.trim())) {
      // Once more, because the project's hiding settings can change while feedback waits.
      await saveApiFeedback(ctx, hidePrivateText(project, feedback), sentAt);
      await freeWaitingPlace(ctx, feedback.projectId, shard);
      return null;
    }
    const wait = EARLY_FEEDBACK_WAITS_MS[attempt + 1];
    if (wait !== undefined) {
      await ctx.scheduler.runAfter(wait, internal.evaluationEngine.saveEarlyFeedback, { feedback, sentAt, attempt: attempt + 1, shard });
      return null;
    }
    await freeWaitingPlace(ctx, feedback.projectId, shard);
    await noteDroppedFeedback(ctx, feedback.projectId, feedback.traceId.trim());
    return null;
  },
});

export const getExecutionBundle = internalQuery({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", args.projectId)).take(100);
    const active = evaluators.filter((evaluator) => evaluator.active);
    return Promise.all(active.map(async (evaluator) => {
      const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").first();
      return version ? { evaluator, version } : null;
    })).then((items) => items.filter((item): item is NonNullable<typeof item> => item !== null));
  },
});

export const createOnlineJob = internalMutation({
  args: { projectId: v.id("projects"), traceId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("evaluationJobs").withIndex("by_traceId", (q) => q.eq("traceId", args.traceId)).first();
    if (existing && existing.projectId === args.projectId && existing.mode === "online") return existing._id;
    return ctx.db.insert("evaluationJobs", { projectId: args.projectId, mode: "online", status: "running", traceId: args.traceId, itemCount: 0, completedCount: 0, failedCount: 0, createdBy: "system", createdAt: Date.now() });
  },
});

/** When the graded run last did something. Undefined while its summary is not stored yet, which only happens for a run that is arriving now. */
function runTime(run: Doc<"agentRuns"> | null) {
  const at = Date.parse(run?.lastSpanAt ?? run?.startedAt ?? "");
  return Number.isNaN(at) ? undefined : at;
}

/** Longest group name kept, so a message and a database key stay readable. */
const MAX_GROUP_NAME = 200;
const groupName = (value: string | undefined) => value?.trim().slice(0, MAX_GROUP_NAME) || undefined;

/** Looks up what a graded step belongs to, but only the kinds its monitors measure by. */
async function groupsOf(ctx: MutationCtx, monitors: Doc<"evaluationMonitors">[], run: Doc<"agentRuns"> | null, step: { projectId: Id<"projects">; traceId: string; spanId?: string; environment?: string; modelId?: string; tags?: string[] }): Promise<Doc<"evaluationResults">["groups"]> {
  const kinds = new Set(monitors.flatMap((monitor) => monitor.groupBy ?? []));
  if (!kinds.size) return undefined;
  let promptVersion: string | undefined;
  if (kinds.has("prompt_version")) {
    const links = await ctx.db.query("promptTraceLinks").withIndex("by_traceId", (q) => q.eq("projectId", step.projectId).eq("traceId", step.traceId)).order("desc").take(50);
    // The version on the graded step itself, else the run's latest one.
    const link = links.find((item) => step.spanId !== undefined && item.spanId === step.spanId) ?? links[0];
    if (link) {
      const [prompt, version] = await Promise.all([ctx.db.get(link.promptId), ctx.db.get(link.promptVersionId)]);
      promptVersion = `${prompt?.name.trim().slice(0, 150) ?? "prompt"} v${version?.version ?? link.promptVersionId}`;
    }
  }
  return {
    environment: kinds.has("environment") ? groupName(step.environment || run?.environment) : undefined,
    model: kinds.has("model") ? groupName(step.modelId || run?.primaryModel) : undefined,
    prompt_version: promptVersion,
    tag: kinds.has("tag") ? [...new Set((step.tags ?? []).flatMap((tag) => groupName(tag) ?? []))].slice(0, 50) : undefined,
  };
}

/** Most groups one monitor follows per check, so tags that differ on every run cannot make the check too big to finish. */
const MAX_MONITOR_GROUPS = 100;

/** Splits scores by what the monitor is grouped by, the largest groups first. Scores without a value form a group of their own. */
function splitByGroup(monitor: Doc<"evaluationMonitors">, results: Doc<"evaluationResults">[]): Array<[string | undefined, Doc<"evaluationResults">[]]> {
  if (!monitor.groupBy) return [[undefined, results]];
  const groups = new Map<string | undefined, Doc<"evaluationResults">[]>();
  for (const result of results) {
    const value = result.groups?.[monitor.groupBy];
    const names = Array.isArray(value) ? (value.length ? value : [undefined]) : [value];
    for (const name of names) {
      const members = groups.get(name);
      if (members) members.push(result);
      else groups.set(name, [result]);
    }
  }
  return [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, MAX_MONITOR_GROUPS);
}

const GROUP_LABELS = { environment: "environment", model: "model", prompt_version: "prompt", tag: "tag" } as const;

/** The key an alert of a monitor is saved under. Two groups can cross in the same check, so the group is part of it. */
const monitorAlertId = (kind: "eval-monitor" | "eval-monitor-recovery", monitorId: Id<"evaluationMonitors">, at: number | undefined, group: string | undefined) => `${kind}:${monitorId}:${at}${group === undefined ? "" : `:${group}`}`;

/** What a monitor measures over its window, or null when there are too few scores it can use. */
function measure(monitor: Doc<"evaluationMonitors">, results: Doc<"evaluationResults">[]) {
  if (monitor.aggregation === "average") {
    // A yes/no check averages to the share that passed. A judge that broke gave no score, so it says nothing about the average.
    const values = results.filter((item) => item.status !== "error").map((item) => Number(typeof item.value === "string" ? NaN : item.value)).filter(Number.isFinite);
    if (!values.length || values.length < monitor.minSamples) return null;
    return { measured: values.reduce((sum, value) => sum + value, 0) / values.length, samples: values.length };
  }
  if (!results.length || results.length < monitor.minSamples) return null;
  const failed = results.filter((item) => item.status === "failed" || item.status === "error").length;
  return { measured: monitor.aggregation === "count" ? failed : failed / results.length, samples: results.length };
}

/** Least time between two crossing messages of one monitor, the same as for alert rules. */
const MONITOR_COOLDOWN_MS = 30 * 60_000;

/** A crossing is forgotten when its monitor had too few scores for this long, so the next one is news again. */
const MONITOR_FORGET_MS = 24 * 60 * 60_000;

async function monitorsFor(ctx: MutationCtx, projectId: Id<"projects">, evaluatorId: Id<"evaluators">) {
  const monitors = await ctx.db.query("evaluationMonitors").withIndex("by_projectId_and_active", (q) => q.eq("projectId", projectId).eq("active", true)).take(100);
  return monitors.filter((monitor) => !monitor.evaluatorId || monitor.evaluatorId === evaluatorId);
}

/** Closes the alert a crossing opened, if nobody did yet. */
async function closeCrossing(ctx: MutationCtx, state: Doc<"evaluationMonitorState">, now: number) {
  const open = await ctx.db.query("alerts").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", state.projectId).eq("runId", monitorAlertId("eval-monitor", state.monitorId, state.alertedAt, state.group))).first();
  if (open && (open.state ?? "active") === "active") await ctx.db.patch(open._id, { state: "resolved", resolvedAt: now });
}

/**
 * Closes alerts of groups that got no scores for a day, such as a prompt version that was replaced or everything together from
 * before the monitor was split into groups. Nothing would show their recovery.
 */
async function closeRetiredGroups(ctx: MutationCtx, monitor: Doc<"evaluationMonitors">, scored: Set<string | undefined>, now: number) {
  const told = await ctx.db.query("evaluationMonitorState").withIndex("by_monitorId_and_told", (q) => q.eq("monitorId", monitor._id).eq("told", true)).take(MAX_MONITOR_GROUPS);
  for (const state of told) {
    if (scored.has(state.group) || now - state.updatedAt < MONITOR_FORGET_MS) continue;
    await closeCrossing(ctx, state, now);
    await ctx.db.patch(state._id, { breached: false, told: false });
  }
}

/**
 * Checks the monitors a new score can move. One message goes out when the scores cross the line, then nothing until they
 * recover. A monitor with a group measures each environment, model, prompt version or tag apart, each with its own messages.
 * A new crossing within the cooldown of the last message waits, and is sent by the first bad score after it.
 */
export const checkMonitors = internalMutation({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, { projectId, evaluatorId }) => {
    const now = Date.now();
    const monitors = await monitorsFor(ctx, projectId, evaluatorId);
    if (!monitors.length) return;
    const earliest = now - Math.max(...monitors.map((monitor) => monitor.windowMinutes)) * 60_000;
    // Live scores only: test-set answers share this table, and leaving them out before the limit keeps a big set from crowding live scores out.
    const recentResults = await ctx.db.query("evaluationResults")
      .withIndex("by_projectId", (q) => q.eq("projectId", projectId).gte("_creationTime", earliest))
      .order("desc")
      .filter((q) => q.and(q.eq(q.field("datasetItemId"), undefined), q.neq(q.field("status"), "skipped"), q.or(q.eq(q.field("runAt"), undefined), q.gte(q.field("runAt"), earliest))))
      .take(500);
    const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(100);
    const evaluatorNames = new Map(evaluators.map((item) => [item._id, item.name]));
    for (const monitor of monitors) {
      const windowStart = now - monitor.windowMinutes * 60_000;
      const inWindow = recentResults.filter((item) => item.createdAt >= windowStart && (item.runAt ?? item.createdAt) >= windowStart && (!monitor.evaluatorId || item.evaluatorId === monitor.evaluatorId) && (!monitor.scoreName || evaluatorNames.get(item.evaluatorId) === monitor.scoreName));
      const groups = splitByGroup(monitor, inWindow);
      if (monitor.groupBy) await closeRetiredGroups(ctx, monitor, new Set(groups.map(([group]) => group)), now);
      for (const [group, results] of groups) {
        const reading = measure(monitor, results);
        if (!reading) continue;
        const { measured, samples } = reading;
        const where = monitor.groupBy && group !== undefined ? ` for ${GROUP_LABELS[monitor.groupBy]} ${group}` : "";
        const average = monitor.aggregation === "average";
        const over = average ? measured <= monitor.threshold : measured >= monitor.threshold;
        const recoveryThreshold = monitor.recoveryThreshold ?? monitor.threshold;
        const recovered = !over && (average ? measured >= recoveryThreshold : measured <= recoveryThreshold);

        const prior = await ctx.db.query("evaluationMonitorState").withIndex("by_monitorId_and_group", (q) => q.eq("monitorId", monitor._id).eq("group", group)).first();
        const wasOver = prior?.breached === true && now - prior.updatedAt < MONITOR_FORGET_MS;
        const wasTold = wasOver && prior.told === true;
        const coolingDown = prior?.alertedAt !== undefined && now - prior.alertedAt < MONITOR_COOLDOWN_MS;
        const tell = over && !wasTold && !coolingDown;
        // Between the two lines a monitor that was over stays over until it reaches the recovery line.
        const breached = over || (wasOver && !recovered);
        const state = { projectId, monitorId: monitor._id, group, breached, told: breached && (wasTold || tell), alertedAt: tell ? now : prior?.alertedAt, measured, sampleCount: samples, updatedAt: now };
        if (prior) await ctx.db.replace(prior._id, state);
        else await ctx.db.insert("evaluationMonitorState", state);

        // The alert of a crossing that is over is closed, like a rule's.
        if (prior?.told && !(wasTold && breached)) await closeCrossing(ctx, prior, now);

        // recordAlert saves the alert and sends it in the same transaction as the state above, so a retry finds it told.
        const triggeredAt = new Date(now).toISOString();
        if (tell) {
          await recordAlert(ctx, { projectId, runId: monitorAlertId("eval-monitor", monitor._id, now, group), type: "evaluation_monitor", message: `${monitor.name} crossed ${monitor.threshold}${where} with ${samples} samples (${measured.toFixed(3)}).`, triggeredAt });
        } else if (wasTold && recovered) {
          await recordAlert(ctx, { projectId, runId: monitorAlertId("eval-monitor-recovery", monitor._id, now, group), type: "evaluation_monitor_recovery", message: `${monitor.name} recovered at ${measured.toFixed(3)}${where} with ${samples} samples.`, triggeredAt, state: "resolved" });
        }
      }
    }
  },
});

export const persistExecutionResult = internalMutation({
  args: {
    projectId: v.id("projects"),
    jobId: v.id("evaluationJobs"),
    evaluatorId: v.id("evaluators"),
    evaluatorVersion: v.number(),
    traceId: v.string(),
    spanId: v.optional(v.string()),
    value: v.union(v.number(), v.boolean(), v.string()),
    dataType: v.union(v.literal("boolean"), v.literal("numeric"), v.literal("categorical"), v.literal("text")),
    status: v.union(v.literal("passed"), v.literal("failed"), v.literal("error"), v.literal("skipped")),
    explanation: v.optional(v.string()),
    latencyMs: v.optional(v.number()),
    costUsd: v.optional(v.number()),
    error: v.optional(v.string()),
    dedupeKey: v.optional(v.string()), // left out when nothing was graded, so the step can be graded later
    // What the graded step was sent with, for monitors that measure by it. The run's own values are used when left out.
    environment: v.optional(v.string()),
    modelId: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { environment, modelId, tags, ...args }) => {
    const duplicate = args.dedupeKey && await ctx.db.query("evaluationResults").withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", args.dedupeKey)).first();
    if (duplicate) return { resultId: duplicate._id };
    const now = Date.now();
    const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", args.projectId).eq("runId", args.traceId)).first();
    const monitors = await monitorsFor(ctx, args.projectId, args.evaluatorId);
    const groups = await groupsOf(ctx, monitors, run, { projectId: args.projectId, traceId: args.traceId, spanId: args.spanId, environment, modelId, tags });
    const resultId = await ctx.db.insert("evaluationResults", { ...args, groups, explanation: args.explanation?.slice(0, 4000), error: args.error?.slice(0, 2000), runAt: runTime(run), createdAt: now });
    const job = await ctx.db.get(args.jobId);
    if (job) await ctx.db.patch(args.jobId, { itemCount: Math.max(job.itemCount, job.completedCount + 1), completedCount: job.completedCount + 1, failedCount: job.failedCount + (args.status === "failed" || args.status === "error" ? 1 : 0), status: "completed", completedAt: now });
    const evaluator = await ctx.db.get(args.evaluatorId);
    // A skipped check says nothing about the run, so it leaves no score.
    if (args.status !== "skipped") await ctx.db.insert("scores", { projectId: args.projectId, traceId: args.traceId, spanId: args.spanId, name: evaluator?.name ?? "evaluation", value: args.value, dataType: args.dataType, source: evaluator?.type === "llm_judge" ? "llm" : "code", comment: args.explanation?.slice(0, 4000), createdBy: "system", createdAt: now });
    if (args.status === "failed" || args.status === "error") {
      const existingAnnotation = await ctx.db.query("annotations").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", args.projectId).eq("traceId", args.traceId)).first();
      if (!existingAnnotation) await ctx.db.insert("annotations", { projectId: args.projectId, traceId: args.traceId, spanId: args.spanId, status: "queued", label: evaluator?.name ?? "evaluation_failure", notes: args.explanation?.slice(0, 2000) || args.error?.slice(0, 2000), createdBy: "system", updatedBy: "system", createdAt: now, queuedAt: now });
    }

    // The check reads every recent score, so it runs apart from the save. Inside it, scores saved at the same moment would
    // collide, and one that ran out of tries would be stored as a check that broke.
    if (monitors.length) await ctx.scheduler.runAfter(0, internal.evaluationEngine.checkMonitors, { projectId: args.projectId, evaluatorId: args.evaluatorId });
    return { resultId };
  },
});
