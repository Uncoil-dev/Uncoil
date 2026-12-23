import { v } from "convex/values";
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type DatabaseReader, type MutationCtx } from "./functions";
import { internal } from "./_generated/api";
import { canAccessProject, canAdminProject, hmacSha256 } from "./projects";
import { erasureProofText } from "../src/lib/erasure-proof";
import { secondsUntilNextDay, utcDay } from "../src/lib/plan-limits";

/** Every table that stores rows for one project, with the index that starts with projectId. */
const PROJECT_TABLES = {
  agentRuns: "by_projectId",
  sessions: "by_projectId_and_sessionId",
  alerts: "by_projectId",
  alertRules: "by_projectId",
  automations: "by_projectId",
  dashboardConfigs: "by_projectId",
  dashboardWidgets: "by_projectId",
  comments: "by_projectId",
  savedViews: "by_projectId_and_ownerId",
  prompts: "by_projectId",
  promptVersions: "by_projectId",
  promptTraceLinks: "by_projectId",
  datasets: "by_projectId",
  datasetItems: "by_projectId",
  scores: "by_projectId",
  annotations: "by_projectId",
  annotationReviews: "by_projectId",
  evaluators: "by_projectId",
  evaluatorVersions: "by_projectId",
  evaluationSuites: "by_projectId",
  evaluationJobs: "by_projectId",
  evaluationResults: "by_projectId",
  evaluationMonitors: "by_projectId",
  evaluationMonitorState: "by_projectId",
  evaluationFeedback: "by_projectId",
  experiments: "by_projectId",
  experimentResults: "by_projectId",
  resilienceRuns: "by_projectId",
  resilienceIterations: "by_projectId",
  auditLogs: "by_projectId",
  // Encrypted provider keys: removed on delete, never exported.
  llmConnections: "by_projectId",
  // Derived caches: removed on delete, left out of exports.
  analyticsStatsCache: "by_projectId_and_rangeDays",
  runSpanCache: "by_projectId_and_runId",
  costCounters: "by_projectId_and_period",
} as const;

/**
 * Tables removed on delete but never exported: they hold share tokens, webhook addresses, or
 * derived model output rather than the customer's own records. Two tables with a projectId stay out on purpose:
 * aiCheckTopups holds payment records, and deviceLogins rows are cleared within the hour after they expire.
 */
const PURGE_ONLY_TABLES = {
  // Key hashes: removed on delete, never exported.
  projectApiKeys: "by_projectId",
  sharedTraces: "by_projectId_and_runId",
  alertDeliveries: "by_projectId",
  alertQuietHours: "by_projectId",
  costBudgets: "by_projectId",
  guardHalts: "by_projectId_and_scope_and_target",
  weeklySummaries: "by_projectId",
  topicMaps: "by_projectId",
  topics: "by_projectId",
  traceSummaries: "by_projectId_and_runId",
  scoreConfigs: "by_projectId",
  resolvedErrorGroups: "by_projectId_and_signature",
  // Mirrors agentRuns.keepUntil, which the export already carries.
  keptRuns: "by_projectId_and_keepUntil",
  // Counters behind alert rules and cost budgets, derived from agentRuns.
  alertStats: "by_projectId_and_start_and_environment",
  alertDurations: "by_projectId_and_start_and_environment",
  spendDays: "by_projectId_and_day_and_environment",
  alertEvents: "by_projectId",
  alertStatsState: "by_projectId",
  waitingFeedback: "by_projectId_and_shard",
  // When data last arrived, for live dashboard refresh.
  projectActivity: "by_projectId",
  // AI-written causes, fix notes and setup warnings can quote the project's own text.
  errorGroupExplanations: "by_projectId_and_signature",
  fixes: "by_projectId_and_fingerprint",
  setupNotices: "by_projectId",
  // Counters and send times, of no use once the project is gone. Today's aiCheckUsage row is the exception, see purgeBatch.
  failureEmails: "by_projectId",
  monthlySpans: "by_projectId_and_monthStart",
  aiCheckUsage: "by_projectId_and_day",
  aiCheckMonthlyUsage: "by_projectId_and_month",
  aiCheckDaily: "by_projectId_and_day",
} as const;

type ExportableTable = keyof typeof PROJECT_TABLES;
type ProjectTable = ExportableTable | keyof typeof PURGE_ONLY_TABLES;
const TABLE_INDEXES: Record<ProjectTable, string> = { ...PROJECT_TABLES, ...PURGE_ONLY_TABLES };
const TABLE_NAMES = Object.keys(PROJECT_TABLES) as ExportableTable[];
export const PURGE_NAMES = Object.keys(TABLE_INDEXES) as ProjectTable[];
const NOT_EXPORTED: ExportableTable[] = ["analyticsStatsCache", "runSpanCache", "costCounters", "llmConnections"];
const EXPORT_TABLES = TABLE_NAMES.filter((name) => !NOT_EXPORTED.includes(name));

/** Webhook addresses often carry a token in the URL, so exports leave them out, along with the secret that signs the messages. */
function withoutWebhooks(table: ExportableTable, row: unknown): Record<string, unknown> {
  const safe: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  if (table === "alertRules") {
    delete safe.slackUrl;
    delete safe.webhookUrl;
    delete safe.webhookSecret;
  }
  if (table === "automations") {
    if (safe.actionType !== "github_dispatch") delete safe.destination;
    // Delivery errors can quote a web address, including one the rule used before it was changed.
    delete safe.lastError;
  }
  return safe;
}

/** Which tables a data export contains, in order. */
export const exportTables = query({
  args: {},
  handler: async () => EXPORT_TABLES,
});

/** The slice of a project-scoped query the export and purge paths use. */
interface ProjectRowQuery {
  paginate(opts: PaginationOptions): Promise<PaginationResult<Doc<ProjectTable>>>;
  take(n: number): Promise<Doc<ProjectTable>[]>;
}

// The table and index names are dynamic, so the table-specific builder types cannot express this query.
function projectRows(ctx: { db: DatabaseReader }, table: ProjectTable, projectId: string): ProjectRowQuery {
  const rows = ctx.db.query(table) as unknown as {
    withIndex(index: string, range: (q: { eq(field: "projectId", value: string): unknown }) => unknown): ProjectRowQuery;
  };
  return rows.withIndex(TABLE_INDEXES[table], (q) => q.eq("projectId", projectId));
}

/** One page of one table for the data export. Admins only. */
export const exportPage = query({
  args: {
    projectId: v.id("projects"),
    table: v.string(),
    cursor: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { projectId, table, cursor }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canAdminProject(project, identity)) throw new Error("Admin access required");
    if (!(EXPORT_TABLES as string[]).includes(table)) throw new Error("Unknown table");
    const result = await projectRows(ctx, table as ExportableTable, projectId).paginate({ numItems: 200, cursor });
    return { rows: result.page.map((row) => withoutWebhooks(table as ExportableTable, row)), isDone: result.isDone as boolean, cursor: result.continueCursor as string };
  },
});

const SECRET_FIELDS = ["apiKeyHash", "stripeCustomerId", "stripeSubscriptionId", "stripePriceId", "aiCheckLevelSubscriptionId", "slackWebhookUrl", "teamsWebhookUrl", "discordWebhookUrl"];

/** The project record without secrets (key hash, billing ids, webhook addresses). */
export const exportProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!canAdminProject(project, identity)) throw new Error("Admin access required");
    const safe: Record<string, unknown> = { ...project };
    for (const secret of SECRET_FIELDS) delete safe[secret];
    return safe;
  },
});

const WRITE_BUDGET = 4000;

/**
 * Deletes up to a fixed number of rows across the project tables, then schedules itself until everything is gone.
 * Today's count of free AI use stays until the day is over: the owner's daily limit still needs it (fitsFreeDay), or
 * deleting and remaking a project would give a fresh day.
 */
export const purgeBatch = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const now = Date.now();
    let budget = WRITE_BUDGET;
    let keptToday = false;
    for (const table of PURGE_NAMES) {
      if (budget <= 0) break;
      const rows = await projectRows(ctx, table, projectId).take(budget);
      for (const row of rows) {
        if (table === "aiCheckUsage" && (row as Doc<"aiCheckUsage">).day === utcDay(now)) keptToday = true;
        else await ctx.db.delete(row._id);
      }
      budget -= rows.length;
    }
    if (budget <= 0) await ctx.scheduler.runAfter(0, internal.projectData.purgeBatch, { projectId });
    else if (keptToday) await ctx.scheduler.runAfter(secondsUntilNextDay(new Date(now)) * 1000, internal.projectData.purgeBatch, { projectId });
  },
});

/** Tables with rows for one run, the index that starts with projectId and the run, and that run field. */
const RUN_TABLES = [
  ["agentRuns", "by_projectId_and_runId", "runId"],
  ["keptRuns", "by_projectId_and_runId", "runId"],
  ["alerts", "by_projectId_and_runId", "runId"],
  ["comments", "by_projectId_runId", "runId"],
  ["sharedTraces", "by_projectId_and_runId", "runId"],
  ["runSpanCache", "by_projectId_and_runId", "runId"],
  ["traceSummaries", "by_projectId_and_runId", "runId"],
  ["scores", "by_projectId_and_traceId", "traceId"],
  ["annotations", "by_projectId_and_traceId", "traceId"],
  ["evaluationResults", "by_projectId_and_traceId", "traceId"],
  ["evaluationFeedback", "by_projectId_and_traceId", "traceId"],
  ["promptTraceLinks", "by_traceId", "traceId"],
] as const;
export const ERASE_BATCH = 10;
// Rows read per call. A cached run copy holds every step's input and output, so those are read a few at a time.
const ERASE_BUDGET = 1000;
const LARGE_ROWS = 5;

async function requireAdmin(ctx: MutationCtx, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
  if (!canAdminProject(project, identity)) throw new Error("Admin access required");
  return identity;
}

/**
 * Deletes what the dashboard stores for a few runs and sessions after a deletion request for one end user or one
 * session. Kept runs go too: a deletion request outranks keeping a run. Each call stays within a read budget and
 * returns hasMore until nothing is left, so the caller repeats it with the same ids.
 */
export const eraseRuns = mutation({
  args: { projectId: v.id("projects"), runIds: v.array(v.string()), sessionIds: v.array(v.string()) },
  handler: async (ctx, { projectId, runIds, sessionIds }) => {
    await requireAdmin(ctx, projectId);
    if (runIds.length > ERASE_BATCH || sessionIds.length > ERASE_BATCH) throw new Error(`At most ${ERASE_BATCH} runs and sessions per call`);
    let budget = ERASE_BUDGET;
    let deleted = 0;
    for (const runId of runIds) {
      for (const [table, index, field] of RUN_TABLES) {
        if (budget <= 0) return { deleted, hasMore: true };
        const limit = table === "runSpanCache" ? LARGE_ROWS : budget;
        // Table, index and field come from the list above, which the table-specific builder types cannot express.
        const rows = await (ctx.db.query(table) as unknown as {
          withIndex(index: string, range: (q: { eq(field: string, value: string): { eq(field: string, value: string): unknown } }) => unknown): { take(n: number): Promise<{ _id: Doc<(typeof RUN_TABLES)[number][0]>["_id"] }[]> };
        }).withIndex(index, (q) => q.eq("projectId", projectId).eq(field, runId)).take(limit);
        for (const row of rows) await ctx.db.delete(row._id);
        deleted += rows.length;
        budget -= table === "runSpanCache" ? rows.length * (ERASE_BUDGET / LARGE_ROWS) : rows.length;
        if (rows.length === limit) return { deleted, hasMore: true };
      }
      // Evaluation jobs carry the graded prompt; their run index has no project, so the project is checked per row.
      const jobs = await ctx.db.query("evaluationJobs").withIndex("by_traceId", (q) => q.eq("traceId", runId)).take(budget);
      for (const job of jobs) if (job.projectId === projectId) { await ctx.db.delete(job._id); deleted++; }
      budget -= jobs.length;
    }
    for (const sessionId of sessionIds) {
      const session = await ctx.db.query("sessions").withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId)).unique();
      if (session) { await ctx.db.delete(session._id); deleted++; }
    }
    return { deleted, hasMore: budget <= 0 };
  },
});

/**
 * Writes one audit log entry for a finished deletion request and drops the project's cached stats, which can list
 * the end user by id. The entry holds a keyed hash of the id, never the id, so the request can be shown done.
 * The web server signs the record once the data is gone. A record without that signature still gets an entry, since
 * a web server from before signing sends real ones too, but the entry says the deletion is not confirmed.
 */
export const recordErasure = mutation({
  args: { projectId: v.id("projects"), kind: v.union(v.literal("endUser"), v.literal("session")), subjectHash: v.string(), runs: v.number(), steps: v.number(), proof: v.optional(v.string()) },
  handler: async (ctx, { projectId, kind, subjectHash, runs, steps, proof }) => {
    const identity = await requireAdmin(ctx, projectId);
    const cached = await ctx.db.query("analyticsStatsCache").withIndex("by_projectId_and_rangeDays", (q) => q.eq("projectId", projectId)).take(100);
    for (const row of cached) await ctx.db.delete(row._id);
    const confirmed = proof !== undefined && proof === await hmacSha256(erasureProofText({ projectId, kind, subjectHash, runs, steps }));
    const what = kind === "endUser" ? "end user" : "session";
    await ctx.db.insert("auditLogs", {
      projectId, actorId: identity.subject, actorEmail: identity.email, action: "data.erase", resource: what,
      summary: `${confirmed ? "Deleted" : "Not confirmed by the server: deleted"} ${runs} runs and ${steps} steps for one ${what} on request`,
      metadata: { kind, subjectHash, runs: String(runs), steps: String(steps), confirmed: String(confirmed) },
      createdAt: Date.now(),
    });
  },
});
