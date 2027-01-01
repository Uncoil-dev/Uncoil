import { v } from "convex/values";
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type DatabaseReader, type MutationCtx, type QueryCtx } from "./functions";
import { internal } from "./_generated/api";
import { sizeOf } from "./linkedRecords";
import { utcDay } from "../src/lib/plan-limits";
import { withoutSpender } from "./spendMetrics";
import { canAccessProject, canAdminProject, hmacSha256 } from "./projects";
import { erasureProofText } from "../src/lib/erasure-proof";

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
  waitingFeedback: "by_projectId_and_shard",
  // Counters behind alert rules and cost budgets, derived from agentRuns.
  alertStats: "by_projectId_and_start_and_environment",
  alertDurations: "by_projectId_and_start_and_environment",
  spendDays: "by_projectId_and_day_and_environment",
  alertEvents: "by_projectId",
  alertStatsState: "by_projectId",
  // When data last arrived, for live dashboard refresh.
  projectActivity: "by_projectId",
  // AI-written causes, fix notes and setup warnings can quote the project's own text.
  errorGroupExplanations: "by_projectId_and_signature",
  fixes: "by_projectId_and_fingerprint",
  setupNotices: "by_projectId",
  // Counters and send times, of no use once the project is gone.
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
interface ProjectRowQuery extends AsyncIterable<Doc<ProjectTable>> {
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

const WRITE_BUDGET = 2000;
/** A saved copy of a run can be 1 MiB, and a mutation stops at 16 MiB read, where a deleted row counts twice. */
const PURGE_BYTES = 4 * 1024 * 1024;

/** Today's count of AI on Uncoil's key outlives its project until midnight UTC, so deleting and remaking a project gives no fresh day. */
const countsToday = (table: ProjectTable, row: object) => table === "aiCheckUsage" && (row as Doc<"aiCheckUsage">).day === utcDay(Date.now());

/** Whether anything of a project is left that should be gone, for a deletion that has to be complete before it is called finished. */
export async function hasProjectRows(ctx: { db: DatabaseReader }, projectId: Id<"projects">) {
  // A project has one count per day, so of two rows one is always older than today's.
  for (const table of PURGE_NAMES) if ((await projectRows(ctx, table, projectId).take(2)).some((row) => !countsToday(table, row))) return true;
  return false;
}

/** Deletes up to a fixed number and size of rows across the project tables, then schedules itself until everything is gone. */
export const purgeBatch = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    let rows = 0;
    let bytes = 0;
    let atMidnight = false;
    for (const table of PURGE_NAMES) {
      for await (const row of projectRows(ctx, table, projectId)) {
        if (countsToday(table, row)) {
          atMidnight = true;
          continue;
        }
        await ctx.db.delete(row._id);
        bytes += sizeOf(row);
        if (++rows < WRITE_BUDGET && bytes < PURGE_BYTES) continue;
        await ctx.scheduler.runAfter(0, internal.projectData.purgeBatch, { projectId });
        return;
      }
    }
    if (atMidnight) await ctx.scheduler.runAt(Date.parse(utcDay(Date.now())) + 86_400_000, internal.projectData.purgeBatch, { projectId });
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
/** What replaces a note about an erased run. The row stays, because it marks when an error was fixed for everyone. */
export const ERASED_NOTE = "Note removed with the run it was about.";
export const TOPICS_CLEARED = "Topics were cleared because someone's data was deleted. Refresh the map to build it again.";
/** What a budget alert says in place of the id of someone whose data was deleted. */
export const ERASED_PERSON = "someone whose data was deleted";
export const ERASE_BATCH = 10;
// Rows read per call. A cached run copy holds every step's input and output, so those are read a few at a time.
const ERASE_BUDGET = 1000;
const LARGE_ROWS = 5;

async function requireAdmin(ctx: Pick<QueryCtx, "auth" | "db">, projectId: Id<"projects">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  const project = await ctx.db.get(projectId);
  if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
  if (!canAdminProject(project, identity)) throw new Error("Admin access required");
  return identity;
}

/** Topic names and descriptions are made from run summaries, so they go once a run behind them does. The next build makes them again from the runs that are left. */
async function clearTopicsOf(ctx: MutationCtx, projectId: Id<"projects">, runIds: string[]) {
  const topics = await ctx.db.query("topics").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(500);
  if (!topics.length) return 0;
  const summaries = await Promise.all(runIds.map((runId) => ctx.db.query("traceSummaries").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).first()));
  if (!summaries.some(Boolean) && !topics.some((topic) => topic.sampleRunIds.some((runId) => runIds.includes(runId)))) return 0;
  for (const topic of topics) await ctx.db.delete(topic._id);
  const map = await ctx.db.query("topicMaps").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
  if (map?.status === "ready") await ctx.db.patch(map._id, { message: TOPICS_CLEARED });
  return topics.length;
}

/** A session that also holds runs of someone else, counted again from only those runs. */
const sharedSession = v.object({
  sessionId: v.string(), endUserId: v.optional(v.string()), traceName: v.optional(v.string()), tags: v.array(v.string()),
  traceCount: v.number(), spanCount: v.number(), totalCostUsd: v.number(),
});

/**
 * Deletes what the dashboard stores for a few runs and sessions after a deletion request for one end user, one
 * session or one run. Kept runs go too: a deletion request outranks keeping a run. Each call stays within a read budget and
 * returns hasMore until nothing is left, so the caller repeats it with the same ids. `sharedSessions` stay, with
 * their person, name, tags and totals taken from the runs that are left. Their dates and last status are not worked out again.
 * With `emptySessionsOnly`, a session that has a run again is left alone: someone started it after the deletion.
 */
export const eraseRuns = mutation({
  args: { projectId: v.id("projects"), runIds: v.array(v.string()), sessionIds: v.array(v.string()), sharedSessions: v.optional(v.array(sharedSession)), emptySessionsOnly: v.optional(v.boolean()) },
  handler: async (ctx, { projectId, runIds, sessionIds, sharedSessions = [], emptySessionsOnly }) => {
    await requireAdmin(ctx, projectId);
    if (runIds.length > ERASE_BATCH || sessionIds.length > ERASE_BATCH || sharedSessions.length > ERASE_BATCH) throw new Error(`At most ${ERASE_BATCH} runs and sessions per call`);
    let budget = ERASE_BUDGET;
    let deleted = await clearTopicsOf(ctx, projectId, runIds);
    for (const runId of runIds) {
      // Reviewers' notes hang on the review item, not on the run, so they go before the item does.
      const items = await ctx.db.query("annotations").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", projectId).eq("traceId", runId)).take(budget);
      for (const item of items) {
        const reviews = await ctx.db.query("annotationReviews").withIndex("by_annotationId", (q) => q.eq("annotationId", item._id)).take(budget);
        for (const review of reviews) await ctx.db.delete(review._id);
        deleted += reviews.length;
        budget -= reviews.length;
        if (budget <= 0) return { deleted, hasMore: true };
      }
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
      // Evaluation jobs carry the graded prompt.
      const jobs = await ctx.db.query("evaluationJobs").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", projectId).eq("traceId", runId)).take(budget);
      for (const job of jobs) await ctx.db.delete(job._id);
      deleted += jobs.length;
      budget -= jobs.length;
      const counter = await ctx.db.query("costCounters").withIndex("by_projectId_and_period", (q) => q.eq("projectId", projectId).eq("period", `run:${runId}`)).unique();
      if (counter) { await ctx.db.delete(counter._id); deleted++; }
      const fixes = await ctx.db.query("fixes").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).collect();
      for (const fix of fixes) await ctx.db.patch(fix._id, { note: ERASED_NOTE, runId: undefined });
      // The stop itself stays: lifting it could let an agent that is still going carry on.
      const halt = await ctx.db.query("guardHalts").withIndex("by_projectId_and_scope_and_target", (q) => q.eq("projectId", projectId).eq("scope", "run").eq("target", runId)).first();
      if (halt) await ctx.db.patch(halt._id, { reason: "Stopped by kill switch." });
    }
    const sessionRow = (sessionId: string) => ctx.db.query("sessions").withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId)).unique();
    for (const sessionId of sessionIds) {
      if (emptySessionsOnly && await ctx.db.query("agentRuns").withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId)).first()) continue;
      const session = await sessionRow(sessionId);
      if (session) { await ctx.db.delete(session._id); deleted++; }
    }
    for (const { sessionId, endUserId, traceName, ...left } of sharedSessions) {
      const session = await sessionRow(sessionId);
      if (session) await ctx.db.patch(session._id, { ...left, endUserId, traceName });
    }
    return { deleted, hasMore: budget <= 0 };
  },
});

/** Takes the listed end users off sessions that stay because someone else used them too: a late step can put them back. */
export const forgetInSessions = mutation({
  args: { projectId: v.id("projects"), sessionIds: v.array(v.string()), endUserIds: v.array(v.string()) },
  handler: async (ctx, { projectId, sessionIds, endUserIds }) => {
    await requireAdmin(ctx, projectId);
    if (sessionIds.length > MAX_PEOPLE || endUserIds.length > MAX_PEOPLE) throw new Error("Too many ids per call");
    for (const sessionId of sessionIds) {
      const session = await ctx.db.query("sessions").withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId)).unique();
      if (session?.endUserId && endUserIds.includes(session.endUserId)) await ctx.db.patch(session._id, { endUserId: undefined });
    }
  },
});

const MAX_PEOPLE = 100;
const MAX_ERROR_GROUPS = 100;
// A comment and a reason can hold 10,000 characters each, so feedback is read a few rows at a time.
const FEEDBACK_BATCH = 50;
const FEEDBACK_SHOWN = 100;

/** Feedback the listed end users gave, wherever it was given: it can sit on a run that carries no user id. */
const feedbackFrom = (ctx: { db: DatabaseReader }, projectId: Id<"projects">, endUserId: string) =>
  ctx.db.query("evaluationFeedback").withIndex("by_projectId_and_endUserId", (q) => q.eq("projectId", projectId).eq("endUserId", endUserId));

/** One end user's daily cost counters. An id may itself contain ":day:", so only a plain date right after this id counts. */
async function countersOf(ctx: { db: DatabaseReader }, projectId: Id<"projects">, endUserId: string) {
  const prefix = `user:${endUserId}:day:`;
  const rows = await ctx.db.query("costCounters").withIndex("by_projectId_and_period", (q) => q.eq("projectId", projectId).gte("period", prefix).lt("period", `user:${endUserId}:day;`)).collect();
  return rows.filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.period.slice(prefix.length)));
}

const budgetAlerts = (ctx: { db: DatabaseReader }, projectId: Id<"projects">) =>
  ctx.db.query("alerts").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).gte("runId", "budget:").lt("runId", "budget;")).collect();

/**
 * What is stored about one end user outside their runs, shown before a deletion is confirmed: the runs they gave
 * feedback on (the first 100, `more` when there are others) and how many cost counters and budget alerts carry
 * their id. Admins only.
 */
export const personRecords = query({
  args: { projectId: v.id("projects"), endUserId: v.string() },
  handler: async (ctx, { projectId, endUserId }) => {
    await requireAdmin(ctx, projectId);
    const feedback = await feedbackFrom(ctx, projectId, endUserId).take(FEEDBACK_SHOWN + 1);
    const alerts = (await budgetAlerts(ctx, projectId)).filter((alert) => withoutSpender(alert.message, endUserId, "") !== alert.message);
    return {
      feedback: feedback.slice(0, FEEDBACK_SHOWN).map((row) => row.traceId), more: feedback.length > FEEDBACK_SHOWN,
      other: (await countersOf(ctx, projectId, endUserId)).length + alerts.length,
    };
  },
});

/**
 * Deletes what is kept outside single runs after a deletion request: the AI explanations of errors the deleted runs
 * hit (one is written from an example run and shown for everyone, and is written again when someone opens the error),
 * and for end users their feedback on any run, their daily cost counters and their id in budget alerts.
 * Repeat while hasMore.
 */
export const eraseLeftovers = mutation({
  args: { projectId: v.id("projects"), endUserIds: v.array(v.string()), errorGroups: v.array(v.string()) },
  handler: async (ctx, { projectId, endUserIds, errorGroups }) => {
    await requireAdmin(ctx, projectId);
    if (endUserIds.length > MAX_PEOPLE || errorGroups.length > MAX_ERROR_GROUPS) throw new Error("Too many ids per call");
    for (const id of errorGroups) {
      // Stored as "<group>#v<prompt version>", older rows without the version. "$" is the character after "#".
      const rows = await ctx.db.query("errorGroupExplanations").withIndex("by_projectId_and_signature", (q) => q.eq("projectId", projectId).gte("signature", id).lt("signature", `${id}$`)).collect();
      for (const row of rows) await ctx.db.delete(row._id);
    }
    if (!endUserIds.length) return { hasMore: false };
    let budget = FEEDBACK_BATCH;
    for (const endUserId of endUserIds) {
      const feedback = await feedbackFrom(ctx, projectId, endUserId).take(budget);
      for (const row of feedback) {
        // Each piece of feedback was saved together with a score that carries the same comment, person and time. Only
        // scores saved at that moment are read, since one person can leave hundreds on one run.
        const scores = await ctx.db.query("scores").withIndex("by_projectId_traceId_createdBy", (q) => q.eq("projectId", projectId).eq("traceId", row.traceId).eq("createdBy", endUserId).gte("_creationTime", row._creationTime - 1000).lte("_creationTime", row._creationTime + 1000)).collect();
        for (const score of scores) if (score.source === "user" && score.createdAt === row.createdAt) await ctx.db.delete(score._id);
        await ctx.db.delete(row._id);
      }
      budget -= feedback.length;
      if (budget <= 0) return { hasMore: true };
      for (const counter of await countersOf(ctx, projectId, endUserId)) await ctx.db.delete(counter._id);
    }
    for (const alert of await budgetAlerts(ctx, projectId)) {
      let message = alert.message;
      for (const id of endUserIds) message = withoutSpender(message, id, ERASED_PERSON);
      if (message !== alert.message) await ctx.db.patch(alert._id, { message });
    }
    return { hasMore: false };
  },
});

/**
 * Writes one audit log entry for a deletion request, when it starts (`started`) and when it is done, and drops the project's cached stats, which can list
 * the end user by id. The entry holds a keyed hash of the id, never the id, so the request can be shown done.
 * The web server signs both records, the second one once the data is gone. A record without that signature still gets an entry, since
 * a web server from before signing sends real ones too, but the entry says the deletion is not confirmed.
 */
export const recordErasure = mutation({
  args: { projectId: v.id("projects"), kind: v.union(v.literal("endUser"), v.literal("session"), v.literal("run")), subjectHash: v.string(), runs: v.number(), steps: v.number(), started: v.optional(v.boolean()), proof: v.optional(v.string()) },
  handler: async (ctx, { projectId, kind, subjectHash, runs, steps, started, proof }) => {
    const identity = await requireAdmin(ctx, projectId);
    const cached = await ctx.db.query("analyticsStatsCache").withIndex("by_projectId_and_rangeDays", (q) => q.eq("projectId", projectId)).take(100);
    for (const row of cached) await ctx.db.delete(row._id);
    const confirmed = proof !== undefined && proof === await hmacSha256(erasureProofText({ projectId, kind, subjectHash, runs, steps, started }));
    const verb = started ? "Started deleting" : "Deleted";
    const what = kind === "endUser" ? "end user" : kind;
    const gone = kind === "run" ? `one run with ${steps} ${steps === 1 ? "step" : "steps"}` : `${runs} runs and ${steps} steps for one ${what}`;
    await ctx.db.insert("auditLogs", {
      projectId, actorId: identity.subject, actorEmail: identity.email, action: "data.erase", resource: what,
      summary: `${confirmed ? "" : "Not confirmed by the server: "}${confirmed ? verb : verb.toLowerCase()} ${gone} on request`,
      metadata: { kind, subjectHash, runs: String(runs), steps: String(steps), confirmed: String(confirmed) },
      createdAt: Date.now(),
    });
  },
});
