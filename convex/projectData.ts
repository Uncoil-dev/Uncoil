import { v } from "convex/values";
import type { PaginationOptions, PaginationResult } from "convex/server";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, query, type DatabaseReader } from "./_generated/server";
import { internal } from "./_generated/api";
import { canAccessProject, canAdminProject } from "./projects";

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
 * derived model output rather than the customer's own records.
 */
const PURGE_ONLY_TABLES = {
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
} as const;

type ExportableTable = keyof typeof PROJECT_TABLES;
type ProjectTable = ExportableTable | keyof typeof PURGE_ONLY_TABLES;
const TABLE_INDEXES: Record<ProjectTable, string> = { ...PROJECT_TABLES, ...PURGE_ONLY_TABLES };
const TABLE_NAMES = Object.keys(PROJECT_TABLES) as ExportableTable[];
const PURGE_NAMES = Object.keys(TABLE_INDEXES) as ProjectTable[];
const NOT_EXPORTED: ExportableTable[] = ["analyticsStatsCache", "runSpanCache", "costCounters", "llmConnections"];
const EXPORT_TABLES = TABLE_NAMES.filter((name) => !NOT_EXPORTED.includes(name));

/** Webhook addresses often carry a token in the URL, so exports leave them out. */
function withoutWebhooks(table: ExportableTable, row: unknown): Record<string, unknown> {
  const safe: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  if (table === "alertRules") {
    delete safe.slackUrl;
    delete safe.webhookUrl;
    delete safe.webhookSecret;
  }
  // Delivery errors can quote the destination, so they go with it.
  if (table === "automations" && safe.actionType !== "github_dispatch") {
    delete safe.destination;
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

const SECRET_FIELDS = ["apiKeyHash", "stripeCustomerId", "stripeSubscriptionId", "stripePriceId", "slackWebhookUrl", "teamsWebhookUrl", "discordWebhookUrl", "runWebhookUrl", "runWebhookSecret"];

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

/** Deletes up to a fixed number of rows across the project tables, then schedules itself until everything is gone. */
export const purgeBatch = internalMutation({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    let budget = WRITE_BUDGET;
    for (const table of PURGE_NAMES) {
      if (budget <= 0) break;
      const rows = await projectRows(ctx, table, projectId).take(budget);
      for (const row of rows) await ctx.db.delete(row._id);
      budget -= rows.length;
    }
    if (budget <= 0) await ctx.scheduler.runAfter(0, internal.projectData.purgeBatch, { projectId });
  },
});
