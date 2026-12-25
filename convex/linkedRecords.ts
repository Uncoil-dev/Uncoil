import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { periodBounds } from "./spendMetrics";

/**
 * What the daily clean-up removes along with a run: its alerts, AI check results and their jobs, the scores and
 * waiting review items a check made, its AI summary and the saved copy of its steps. Anything a person made
 * (comments, datasets and their test results, human and user scores, review items someone worked on) is left alone.
 */
export const LINKED_TABLES = ["alerts", "evaluationResults", "evaluationJobs", "scores", "annotations", "traceSummaries", "runSpanCache"] as const;
export type LinkedTable = (typeof LINKED_TABLES)[number];
export type LinkedCounts = Partial<Record<LinkedTable, number>>;

/** Linked records are only counted until this is set to "delete" on the Convex deployment. Read on every batch, so changing it back stops a run midway. */
export const deletesLinkedRecords = () => process.env.UNCOIL_RETENTION_LINKED === "delete";

/** Where one run, and the call as a whole, stops: linked rows, and the size of what was read. Convex stops a mutation at 16 MiB read, counts a deleted row twice, and one saved copy can be 1 MiB. */
export const ROWS_PER_CALL = 500;
export const BYTES_PER_CALL = 2 * 1024 * 1024;

export const sizeOf = (row: unknown) => new TextEncoder().encode(JSON.stringify(row)).length;

/** A review item a check put in line and nobody has opened, edited, labelled or given back. */
async function untouchedReviewItem(ctx: MutationCtx, item: Doc<"annotations">) {
  if (item.createdBy !== "system" || item.status !== "queued" || item.assignee || item.updatedBy || item.labels || item.confidence !== undefined) return false;
  return (await ctx.db.query("annotationReviews").withIndex("by_annotationId", (q) => q.eq("annotationId", item._id)).first()) === null;
}

const madeByCheck = (score: Doc<"scores">) => score.createdBy === "system" && (score.source === "llm" || score.source === "code");

/** Checks run by Uncoil, and grades a coding agent sends in. Any other job was started by a person. */
const JOB_MAKERS = ["system", "coding-agent"];

/** Whether a row was made by Uncoil rather than by a person. */
async function removable(ctx: MutationCtx, table: LinkedTable, row: Doc<LinkedTable>) {
  if (table === "scores") return madeByCheck(row as Doc<"scores">);
  if (table === "evaluationJobs") return JOB_MAKERS.includes((row as Doc<"evaluationJobs">).createdBy);
  if (table === "annotations") return untouchedReviewItem(ctx, row as Doc<"annotations">);
  return true;
}

/** The rows of one table that carry a run's id. */
function rowsOfRun(ctx: MutationCtx, table: LinkedTable, projectId: Id<"projects">, runId: string): AsyncIterable<Doc<LinkedTable>> {
  switch (table) {
    case "alerts": return ctx.db.query("alerts").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId));
    case "evaluationResults": return ctx.db.query("evaluationResults").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", projectId).eq("traceId", runId));
    case "evaluationJobs": return ctx.db.query("evaluationJobs").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", projectId).eq("traceId", runId));
    // Only scores Uncoil made are read: a run can hold any number of scores from people, and reading past those would use up every call.
    case "scores": return ctx.db.query("scores").withIndex("by_projectId_traceId_createdBy", (q) => q.eq("projectId", projectId).eq("traceId", runId).eq("createdBy", "system"));
    case "annotations": return ctx.db.query("annotations").withIndex("by_projectId_and_traceId", (q) => q.eq("projectId", projectId).eq("traceId", runId));
    case "traceSummaries": return ctx.db.query("traceSummaries").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId));
    case "runSpanCache": return ctx.db.query("runSpanCache").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId));
  }
}

/** Linked rows handled and bytes read so far. */
export type Budget = { rows: number; bytes: number };
export const spent = (budget: Budget) => budget.rows >= ROWS_PER_CALL || budget.bytes >= BYTES_PER_CALL;

/**
 * Counts, and with `remove` deletes, what belongs to one run, and adds it to the call's total. Returns false when the
 * run holds more than one call takes. Only removable rows count for that, so every further call gets closer to the end.
 */
export async function clearLinkedToRun(ctx: MutationCtx, projectId: Id<"projects">, runId: string, remove: boolean, total: Budget, counts: LinkedCounts) {
  // A run gets the full allowance of its own, so one that starts near the end of a call is still finished in it.
  const own = { rows: 0, bytes: 0 };
  // What people made stays and would be read again by every call, so there is a limit on it too.
  const theirs = { rows: 0, bytes: 0 };
  for (const table of LINKED_TABLES) {
    for await (const row of rowsOfRun(ctx, table, projectId, runId)) {
      const size = sizeOf(row);
      total.bytes += size;
      total.rows++;
      if (!(await removable(ctx, table, row))) {
        theirs.rows++;
        theirs.bytes += size;
        // The run is not held up: whatever is behind these rows is found by the sweep once the run is gone.
        if (spent(theirs)) break;
        continue;
      }
      if (remove) await ctx.db.delete(row._id);
      counts[table] = (counts[table] ?? 0) + 1;
      own.rows++;
      own.bytes += size;
      if (spent(own)) return false;
    }
  }
  return true;
}

/** Whether an alert is about something still going on: its rule is firing, its monitor still sees bad scores, or its budget is over for the current week or month. */
async function stillOpen(ctx: MutationCtx, alert: Doc<"alerts">, now: number) {
  if ((alert.state ?? "active") !== "active") return false;
  if (alert.ruleId) {
    const rule = await ctx.db.get(alert.ruleId);
    return rule !== null && rule.enabled && rule.state === "firing";
  }
  const [kind, id, period] = alert.runId.split(":");
  if (kind === "eval-monitor") {
    // A crossing is closed when the scores recover, so an open one of a monitor that still runs is current.
    const monitorId = ctx.db.normalizeId("evaluationMonitors", id ?? "");
    return Boolean(monitorId && (await ctx.db.get(monitorId))?.active);
  }
  if (kind !== "budget") return false;
  const budgetId = ctx.db.normalizeId("costBudgets", id ?? "");
  const budget = budgetId && (await ctx.db.get(budgetId));
  return Boolean(budget && budget.enabled && periodBounds(budget.period, now).key === period);
}

const PAGE = 200;

/** One page of a table's rows from before the cutoff, oldest first. */
function oldRows(ctx: MutationCtx, table: LinkedTable, projectId: Id<"projects">, olderThan: number, cursor: string | null) {
  const page = { numItems: PAGE, cursor, maximumBytesRead: BYTES_PER_CALL };
  switch (table) {
    case "alerts": return ctx.db.query("alerts").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", olderThan)).paginate(page);
    case "evaluationResults": return ctx.db.query("evaluationResults").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", olderThan)).paginate(page);
    case "evaluationJobs": return ctx.db.query("evaluationJobs").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", olderThan)).paginate(page);
    case "scores": return ctx.db.query("scores").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", olderThan)).paginate(page);
    case "annotations": return ctx.db.query("annotations").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", olderThan)).paginate(page);
    case "traceSummaries": return ctx.db.query("traceSummaries").withIndex("by_projectId", (q) => q.eq("projectId", projectId).lt("_creationTime", olderThan)).paginate(page);
    case "runSpanCache": return ctx.db.query("runSpanCache").withIndex("by_projectId_and_updatedAt", (q) => q.eq("projectId", projectId).lt("updatedAt", olderThan)).paginate(page);
  }
}

/**
 * One page of old rows whose run is already gone, for what earlier clean-ups left behind and for alerts that belong
 * to a rule or budget. A row whose run still exists is skipped: it goes together with that run (clearLinkedToRun).
 * Saved copies are rebuilt from the stored steps when someone opens the run, so an old copy always goes unless the
 * run is kept, whatever the switch says. `olderThan` picks the page and has to stay the same while paging, because a
 * cursor only works for the range it came from. `cutoff` is the project's limit right now and decides what is old.
 */
export async function sweepOldRows(ctx: MutationCtx, projectId: Id<"projects">, table: LinkedTable, olderThan: number, cutoff: number, cursor: string | null, remove: boolean, now: number) {
  const page = await oldRows(ctx, table, projectId, olderThan, cursor);
  const seen = new Map<string, { exists: boolean; kept: boolean }>();
  const lookUp = async (runId: string) => {
    const known = seen.get(runId);
    if (known) return known;
    const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).first();
    const keep = await ctx.db.query("keptRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).first();
    const state = { exists: run !== null, kept: Math.max(run?.keepUntil ?? 0, keep?.keepUntil ?? 0) > now };
    seen.set(runId, state);
    return state;
  };
  let found = 0;
  for (const row of page.page) {
    if ((table === "runSpanCache" ? (row as Doc<"runSpanCache">).updatedAt : row._creationTime) >= cutoff) continue;
    // Results and jobs without a run come from tests on a dataset, which stay like experiments do.
    const runId = "runId" in row ? row.runId : row.traceId;
    if (!runId) continue;
    const run = await lookUp(runId);
    if (run.kept || (run.exists && table !== "runSpanCache")) continue;
    if (!(await removable(ctx, table, row))) continue;
    if (table === "alerts") {
      const alert = row as Doc<"alerts">;
      // An alert that went off again carries the newer time.
      if (Date.parse(alert.triggeredAt) >= cutoff || (await stillOpen(ctx, alert, now))) continue;
    }
    found++;
    if (remove || table === "runSpanCache") await ctx.db.delete(row._id);
  }
  return { found, continueCursor: page.isDone ? null : page.continueCursor };
}
