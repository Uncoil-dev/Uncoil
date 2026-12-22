import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { checkTrigger, judgeModel } from "./autoScoring";
import { internal } from "./_generated/api";
import { holdFreeBudget, projectDay, type AiGrant } from "./freeAiBudget";
import { requireServer } from "./serverAuth";
import { aiCheckDailyLimit, aiCheckMonthlyLimit, monthKey, utcDay, type FreeDailyUse } from "../src/lib/plan-limits";
import { labelVerdict } from "../src/lib/judge-agreement";
import { projectPlanTier } from "../src/lib/past-due-grace";

function orgId(identity: unknown) {
  const value = (identity as { orgId?: unknown; org_id?: unknown }).orgId ?? (identity as { org_id?: unknown }).org_id;
  return typeof value === "string" && value ? value : undefined;
}
function canAccess(project: Doc<"projects">, identity: { subject: string; tokenIdentifier: string }) {
  const id = orgId(identity);
  return Boolean(id && project.clerkOrgId === id) || project.clerkUserId === identity.subject;
}
async function callerProjects(ctx: QueryCtx, identity: { subject: string }) {
  const id = orgId(identity);
  return id
    ? await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", id)).order("desc").take(50)
    : await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", identity.subject)).order("desc").take(50);
}
async function requireProject(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Unauthorized");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccess(project, identity)) throw new Error("Project not found or access denied");
  return { identity };
}

export const list = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return [];
    return ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(100);
  },
});

export const create = mutation({
  args: { projectId: v.id("projects"), name: v.string(), type: v.union(v.literal("code"), v.literal("llm_judge")), criteria: v.string() },
  handler: async (ctx, args) => {
    const { identity } = await requireProject(ctx, args.projectId);
    const name = args.name.trim();
    const criteria = args.criteria.trim();
    if (!name || !criteria) throw new Error("Evaluator name and criteria are required");
    const duplicate = await ctx.db.query("evaluators").withIndex("by_projectId_and_name", (q) => q.eq("projectId", args.projectId).eq("name", name)).first();
    if (duplicate) throw new Error("An evaluator with this name already exists");
    const now = Date.now();
    return ctx.db.insert("evaluators", { projectId: args.projectId, name, type: args.type, criteria, active: true, createdBy: identity.subject, createdAt: now, updatedAt: now });
  },
});

export const setActive = mutation({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators"), active: v.boolean() },
  handler: async (ctx, args) => {
    await requireProject(ctx, args.projectId);
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) throw new Error("Evaluator not found");
    await ctx.db.patch(args.evaluatorId, { active: args.active, deactivatedAt: args.active ? undefined : Date.now(), updatedAt: Date.now() });
  },
});

export const get = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return null;
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId || !evaluator.active) return null;
    return evaluator;
  },
});

const STATS_WINDOW = 50;

/** Every evaluator with its newest configuration and how its last runs went (up to 50 runs each). */
export const overview = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return [];
    const evaluators = await ctx.db.query("evaluators").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(100);
    return Promise.all(evaluators.map(async (evaluator) => {
      const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").first();
      const results = await ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluator._id)).order("desc").take(STATS_WINDOW);
      const passed = results.filter((result) => result.status === "passed").length;
      const failed = results.filter((result) => result.status === "failed").length;
      const errored = results.filter((result) => result.status === "error").length;
      const judged = passed + failed;
      const numbers = results.flatMap((result) => (typeof result.value === "number" && result.status !== "error" && result.status !== "skipped" ? [result.value] : []));
      return {
        evaluator,
        config: version ? { version: version.version, ...version.config } : null,
        stats: { runs: results.length, windowFull: results.length === STATS_WINDOW, passed, failed, errored, passRate: judged ? passed / judged : null, average: numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null, lastRunAt: results[0]?.createdAt ?? null },
      };
    }));
  },
});

const FEEDBACK_SCORE_NAME = "feedback";

/** An AI judge's saved settings plus up to `limit` runs the person has already judged (reviewer labels Good or Bad, or a thumbs up or down), newest first. */
export const agreementSetup = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators"), limit: v.number() },
  handler: async (ctx, { projectId, evaluatorId, limit }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccess(project, identity)) return null;
    const evaluator = await ctx.db.get(evaluatorId);
    if (!evaluator || evaluator.projectId !== projectId) return null;
    const version = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", evaluatorId)).order("desc").first();
    const cap = Math.max(1, Math.min(Math.floor(limit), 20));
    const runs = new Map<string, boolean>();
    const reviewed = await ctx.db.query("annotations").withIndex("by_projectId_and_status", (q) => q.eq("projectId", projectId).eq("status", "completed")).order("desc").take(200);
    for (const item of reviewed) {
      const verdict = labelVerdict(item.label);
      if (verdict !== null && !runs.has(item.traceId)) runs.set(item.traceId, verdict);
    }
    const scores = await ctx.db.query("scores").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).order("desc").take(500);
    for (const score of scores) {
      if (score.name === FEEDBACK_SCORE_NAME && score.traceId && !score.spanId && typeof score.value === "boolean" && !runs.has(score.traceId)) runs.set(score.traceId, score.value);
    }
    return {
      evaluator: { name: evaluator.name, type: evaluator.type, criteria: evaluator.criteria },
      config: version ? { prompt: version.config.prompt, model: version.config.model } : null,
      runs: [...runs].slice(0, cap).map(([traceId, good]) => ({ traceId, good })),
    };
  },
});

/** The most recent runs of one evaluator, newest first. */
export const recentResults = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return [];
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) return [];
    return ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").take(30);
  },
});

/**
 * Edits an evaluator. The kind (code rule or AI judge) stays fixed; everything else can change.
 * Each save writes a new version, so earlier results keep pointing at the settings that produced them.
 */
export const update = mutation({
  args: {
    projectId: v.id("projects"),
    evaluatorId: v.id("evaluators"),
    name: v.string(),
    criteria: v.string(),
    scoreType: v.union(v.literal("boolean"), v.literal("numeric")),
    model: v.optional(v.string()),
    sampleRate: v.number(),
    enabledOnline: v.boolean(),
    trigger: v.optional(v.object({ when: v.union(v.literal("every"), v.literal("failed"), v.literal("run_end")), modelContains: v.optional(v.string()), dailyLimit: v.optional(v.number()) })),
    template: v.optional(v.union(v.literal("groundedness"), v.literal("toxicity"), v.literal("pii"), v.literal("jailbreak"), v.literal("prompt_injection"), v.literal("policy"), v.literal("looks_wrong"))),
  },
  handler: async (ctx, args) => {
    await requireProject(ctx, args.projectId);
    const triggerProblem = checkTrigger(args.trigger);
    if (triggerProblem) throw new Error(triggerProblem);
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) throw new Error("Evaluator not found");
    const name = args.name.trim();
    const criteria = args.criteria.trim();
    if (!name || !criteria) throw new Error("Evaluator name and criteria are required");
    if (name.length > 100) throw new Error("A name can be at most 100 characters");
    if (criteria.length > 20_000) throw new Error("The rule or rubric is too long");
    if (!Number.isFinite(args.sampleRate) || args.sampleRate < 0 || args.sampleRate > 1) throw new Error("Sample rate must be between 0 and 1");
    if (name !== evaluator.name) {
      const duplicate = await ctx.db.query("evaluators").withIndex("by_projectId_and_name", (q) => q.eq("projectId", args.projectId).eq("name", name)).first();
      if (duplicate) throw new Error("An evaluator with this name already exists");
    }
    const isJudge = evaluator.type === "llm_judge";
    if (isJudge && !judgeModel(args.model)) throw new Error("Pick one of the approved judge models");
    const latest = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").first();
    const now = Date.now();
    const scoreType = isJudge ? args.scoreType : "boolean";
    await ctx.db.patch(args.evaluatorId, { name, criteria, updatedAt: now });
    const version = (latest?.version ?? 0) + 1;
    await ctx.db.insert("evaluatorVersions", {
      projectId: args.projectId,
      evaluatorId: args.evaluatorId,
      version,
      config: {
        target: latest?.config.target ?? "trace",
        scoreType,
        prompt: isJudge ? criteria : undefined,
        model: isJudge ? args.model?.trim() : undefined,
        rule: isJudge ? undefined : criteria,
        categories: latest?.config.categories,
        minScore: isJudge && scoreType === "numeric" ? 0 : undefined,
        maxScore: isJudge && scoreType === "numeric" ? 1 : undefined,
        sampleRate: args.enabledOnline ? args.sampleRate : 0,
        enabledOnline: args.enabledOnline,
        trigger: args.enabledOnline ? args.trigger : undefined,
        template: isJudge ? args.template : undefined,
      },
      createdBy: (await ctx.auth.getUserIdentity())!.subject,
      createdAt: now,
    });
    return version;
  },
});

/** How many grades one evaluator has produced since the UTC day began; used to enforce each rule's daily cap. */
export const gradesToday = internalQuery({
  args: { evaluatorId: v.id("evaluators"), since: v.number(), limit: v.number() },
  handler: async (ctx, args) => {
    const recent = await ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").take(args.limit);
    return recent.filter((result) => result.createdAt >= args.since).length;
  },
});

/** Dedupe keys of this evaluator's grades at one version, so a past-runs backfill can skip steps it already graded. */
export const gradedKeys = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators"), version: v.number() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return [];
    const results = await ctx.db.query("evaluationResults").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").take(5000);
    return results.filter((result) => result.evaluatorVersion === args.version && result.dedupeKey).map((result) => result.dedupeKey as string);
  },
});

/** The evaluator's newest saved version number (0 when it has none). */
export const latestVersion = query({
  args: { projectId: v.id("projects"), evaluatorId: v.id("evaluators") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return 0;
    const project = await ctx.db.get(args.projectId);
    if (!project || !canAccess(project, identity)) return 0;
    const evaluator = await ctx.db.get(args.evaluatorId);
    if (!evaluator || evaluator.projectId !== args.projectId) return 0;
    const latest = await ctx.db.query("evaluatorVersions").withIndex("by_evaluatorId", (q) => q.eq("evaluatorId", args.evaluatorId)).order("desc").first();
    return latest?.version ?? 0;
  },
});

/** True when this step has already been graded by this evaluator version. */
export const alreadyGraded = internalQuery({
  args: { dedupeKey: v.string() },
  handler: async (ctx, args) => (await ctx.db.query("evaluationResults").withIndex("by_dedupeKey", (q) => q.eq("dedupeKey", args.dedupeKey)).first()) !== null,
});

/** One free check for today on Uncoil's key: inside the project's daily limit and the monthly budget shared by all free use. */
async function takeFreeCheck(ctx: MutationCtx, projectId: Id<"projects">, limit: number, maxMicroUsd: number | null, now: number, use?: FreeDailyUse): Promise<AiGrant> {
  const day = utcDay(now);
  if (((await projectDay(ctx, { projectId, day }))?.used ?? 0) >= limit) return { ok: false, reason: "checks" };
  const grant = await holdFreeBudget(ctx, maxMicroUsd, now, use && { projectId, use });
  if (!grant.ok) return grant;
  // Read again: reserving the cost may have created the day's row.
  const usage = await projectDay(ctx, { projectId, day });
  if (usage) await ctx.db.patch(usage._id, { used: usage.used + 1 });
  else await ctx.db.insert("aiCheckUsage", { projectId, day, used: 1 });
  return grant;
}

/** A paid project's checks for this month: included with the plan plus its chosen level. */
async function takeMonthlyChecks(ctx: MutationCtx, projectId: Id<"projects">, count: number, limit: number, now: number) {
  const month = monthKey(new Date(now));
  const usage = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", projectId).eq("month", month)).unique();
  const granted = Math.max(0, Math.min(count, limit - (usage?.used ?? 0)));
  if (granted === 0) return 0;
  const used = (usage?.used ?? 0) + granted;
  // Crossing 80% of the month's checks emails the owner once.
  const warn = used >= limit * 0.8 && !usage?.warnedAt80;
  if (usage) await ctx.db.patch(usage._id, { used, ...(warn ? { warnedAt80: true } : {}) });
  else await ctx.db.insert("aiCheckMonthlyUsage", { projectId, month, used, ...(warn ? { warnedAt80: true } : {}) });
  if (warn) await notifyOwner(ctx, projectId, "warn");
  return granted;
}

/** Emails the owner about a paid project's AI checks once per month for a kind of notice. Off when they turned alerts off. */
async function notifyOwner(ctx: MutationCtx, projectId: Id<"projects">, kind: "warn" | "empty") {
  const project = await ctx.db.get(projectId);
  if (!project || project.aiCheckAlertsOff) return;
  await ctx.scheduler.runAfter(0, internal.aiChecks.sendNotice, { projectId, kind });
}

/** Marks the month as having run out of AI checks and tells the owner, once. */
async function noteEmpty(ctx: MutationCtx, projectId: Id<"projects">, now: number) {
  const month = monthKey(new Date(now));
  const usage = await ctx.db.query("aiCheckMonthlyUsage").withIndex("by_projectId_and_month", (q) => q.eq("projectId", projectId).eq("month", month)).unique();
  if (!usage || usage.warnedEmpty) return;
  await ctx.db.patch(usage._id, { warnedEmpty: true });
  await notifyOwner(ctx, projectId, "empty");
}

/** Spends prepaid top-ups that have not expired, soonest expiry first. */
async function takeTopupChecks(ctx: MutationCtx, projectId: Id<"projects">, count: number, now: number) {
  let granted = 0;
  const topups = ctx.db.query("aiCheckTopups").withIndex("by_projectId_and_expiresAt", (q) => q.eq("projectId", projectId).gt("expiresAt", now));
  for await (const topup of topups) {
    if (granted === count) break;
    const take = Math.min(topup.remaining, count - granted);
    if (take === 0) continue;
    await ctx.db.patch(topup._id, { remaining: topup.remaining - take });
    granted += take;
  }
  return granted;
}

/** Takes one AI check on Uncoil's key that costs at most `maxMicroUsd`: the plan's own checks first, then prepaid top-ups. Enterprise and unknown plans are not limited, except internal test projects, which get none. */
async function takeCheck(ctx: MutationCtx, projectId: Id<"projects">, kind: "judge" | "tests", maxMicroUsd: number | null, use?: FreeDailyUse) {
  const grant = await grantCheck(ctx, projectId, maxMicroUsd, use);
  if (grant.ok) await countDaily(ctx, projectId, kind, 1);
  return grant;
}

/** Adds to the project's per-day counter for the Billing usage chart. */
async function countDaily(ctx: MutationCtx, projectId: Id<"projects">, kind: "judge" | "tests", amount: number) {
  const day = utcDay(Date.now());
  const row = await ctx.db.query("aiCheckDaily").withIndex("by_projectId_and_day", (q) => q.eq("projectId", projectId).eq("day", day)).unique();
  if (row) await ctx.db.patch(row._id, { [kind]: row[kind] + amount });
  else await ctx.db.insert("aiCheckDaily", { projectId, day, judge: kind === "judge" ? amount : 0, tests: kind === "tests" ? amount : 0 });
}

const PAID: AiGrant = { ok: true, holdId: null };

async function grantCheck(ctx: MutationCtx, projectId: Id<"projects">, maxMicroUsd: number | null, use?: FreeDailyUse): Promise<AiGrant> {
  const now = Date.now();
  const project = await ctx.db.get(projectId);
  let refused: AiGrant = { ok: false, reason: "checks" };
  if (project?.isInternalTest) return refused;
  const tier = project ? projectPlanTier(project, now) : undefined;
  const daily = aiCheckDailyLimit(tier);
  const monthly = aiCheckMonthlyLimit(tier, project?.aiCheckLevel);
  if (daily !== null) {
    const free = await takeFreeCheck(ctx, projectId, daily, maxMicroUsd, now, use);
    if (free.ok) return free;
    refused = free;
  } else if (monthly === null || await takeMonthlyChecks(ctx, projectId, 1, monthly, now)) return PAID;
  if (await takeTopupChecks(ctx, projectId, 1, now)) return PAID;
  if (monthly !== null) await noteEmpty(ctx, projectId, now);
  return refused;
}

const maxMicroUsd = v.union(v.number(), v.null());

/** Used by the online grader before each AI judge call. */
export const takeAiCheck = internalMutation({
  args: { projectId: v.id("projects"), maxMicroUsd },
  handler: async (ctx, args) => takeCheck(ctx, args.projectId, "judge", args.maxMicroUsd),
});

/**
 * Used by the web server before every AI call on Uncoil's model key. With `check` the call takes one of the project's
 * AI checks. Without it only the shared budget applies, and only when no paid plan covers the call: the open
 * project's plan or, with no project open, any paid project of the caller. Everything else counts as free use.
 * With `daily` free use also has to fit in the project's daily cost limit for that use; the web server checks access to the project first.
 */
export const startAi = mutation({
  args: { serverSecret: v.string(), projectId: v.optional(v.string()), check: v.boolean(), daily: v.optional(v.union(v.literal("prompts"), v.literal("tests"))), maxMicroUsd },
  handler: async (ctx, args): Promise<AiGrant> => {
    requireServer(args.serverSecret);
    const projectId = args.projectId ? ctx.db.normalizeId("projects", args.projectId) : null;
    if (args.check) {
      if (!projectId) throw new Error("Project not found or access denied");
      await requireProject(ctx, projectId);
      return takeCheck(ctx, projectId, "tests", args.maxMicroUsd, args.daily);
    }
    const now = Date.now();
    const identity = await ctx.auth.getUserIdentity();
    const projects = !identity ? [] : args.projectId ? [projectId && await ctx.db.get(projectId)] : await callerProjects(ctx, identity);
    if (identity && projects.some((project) => project && canAccess(project, identity) && !project.isInternalTest && aiCheckDailyLimit(projectPlanTier(project, now)) === null)) return PAID;
    if (!args.daily) return holdFreeBudget(ctx, args.maxMicroUsd, now);
    if (!projectId) throw new Error("Project not found or access denied");
    return holdFreeBudget(ctx, args.maxMicroUsd, now, { projectId, use: args.daily });
  },
});

/** What a check counts for in the free budget when its caller does not say what it can cost. */
const UNMEASURED_CHECK_MICRO_USD = 20_000;

/** For a web server from before `startAi`, which reports no cost: true when the project may make one more AI call. */
export const useAiCheck = mutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, args) => {
    await requireProject(ctx, args.projectId);
    return (await takeCheck(ctx, args.projectId, "tests", UNMEASURED_CHECK_MICRO_USD)).ok;
  },
});
