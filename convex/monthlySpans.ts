import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";

/** Runs read per backfill step. Run documents are large, so a step stays far below the 16 MB read limit. */
export const BACKFILL_PAGE = 1_500;

export function monthStartIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

type Position = { createdAt: string; creationTime: number };

const beforeOrAt = (a: Position, b: Position) => a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.creationTime <= b.creationTime);

/**
 * Adds a run's new spans to the project's counter for the current month. Every span that reaches a run is added once.
 * While the first count of the month is still being built from stored runs (backfill), only runs the backfill
 * has already passed are added here; the rest are picked up when the backfill reaches them, so nothing is
 * counted twice or missed.
 */
export async function countSpans(ctx: MutationCtx, projectId: Id<"projects">, run: Position, testTrace: boolean | undefined, spans = 1) {
  if (testTrace) return;
  const monthStart = monthStartIso();
  if (run.createdAt < monthStart) return;
  const row = await ctx.db.query("monthlySpans").withIndex("by_projectId_and_monthStart", (q) => q.eq("projectId", projectId).eq("monthStart", monthStart)).unique();
  if (!row) {
    await ctx.db.insert("monthlySpans", { projectId, monthStart, spans: 0, complete: false });
    await ctx.scheduler.runAfter(0, internal.monthlySpans.backfillStep, { projectId, monthStart });
    return;
  }
  const passed = row.complete || (row.cursorCreatedAt !== undefined && row.cursorCreationTime !== undefined && beforeOrAt(run, { createdAt: row.cursorCreatedAt, creationTime: row.cursorCreationTime }));
  if (passed) await ctx.db.patch(row._id, { spans: row.spans + spans });
}

/** Counts the stored runs of one project and month a page at a time, then marks the counter complete. */
export const backfillStep = internalMutation({
  args: { projectId: v.id("projects"), monthStart: v.string() },
  handler: async (ctx, { projectId, monthStart }) => {
    const row = await ctx.db.query("monthlySpans").withIndex("by_projectId_and_monthStart", (q) => q.eq("projectId", projectId).eq("monthStart", monthStart)).unique();
    if (!row || row.complete) return { done: true };
    const cursor = row.cursorCreatedAt !== undefined && row.cursorCreationTime !== undefined ? { createdAt: row.cursorCreatedAt, creationTime: row.cursorCreationTime } : null;
    // Resume inside the cursor's timestamp by _creationTime, then fill the page from strictly later timestamps.
    const page = cursor
      ? await ctx.db
          .query("agentRuns")
          .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).eq("createdAt", cursor.createdAt).gt("_creationTime", cursor.creationTime))
          .take(BACKFILL_PAGE)
      : await ctx.db
          .query("agentRuns")
          .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gte("createdAt", monthStart))
          .take(BACKFILL_PAGE);
    if (cursor && page.length < BACKFILL_PAGE) {
      page.push(
        ...(await ctx.db
          .query("agentRuns")
          .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gt("createdAt", cursor.createdAt))
          .take(BACKFILL_PAGE - page.length)),
      );
    }
    const spans = row.spans + page.reduce((total, run) => total + (run.testTrace ? 0 : run.spanCount), 0);
    const last = page.at(-1);
    if (page.length < BACKFILL_PAGE || !last) {
      await ctx.db.patch(row._id, { spans, complete: true, cursorCreatedAt: undefined, cursorCreationTime: undefined });
      return { done: true };
    }
    await ctx.db.patch(row._id, { spans, cursorCreatedAt: last.createdAt, cursorCreationTime: last._creationTime });
    await ctx.scheduler.runAfter(0, internal.monthlySpans.backfillStep, { projectId, monthStart });
    return { done: false };
  },
});
