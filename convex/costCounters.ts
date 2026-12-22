import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireServer } from "./serverAuth";

/**
 * Atomically check and increment a cost counter.
 * Returns { allowed: true } if the increment would stay within the ceiling,
 * or { allowed: false, currentCost: number } if it would exceed it.
 *
 * This serves callers that send no `phase` to /api/orchestration/check-cost (SDK 0.8.1 and older).
 * A refused increment is not stored, so it cannot be used to record money that is already spent.
 */
export const checkAndIncrementCost = mutation({
  args: {
    serverSecret: v.string(),
    projectId: v.id("projects"),
    period: v.string(),
    incrementUsd: v.number(),
    maxCost: v.number(),
  },
  handler: async (ctx, { serverSecret, projectId, period, incrementUsd, maxCost }) => {
    requireServer(serverSecret);
    const existing = await ctx.db
      .query("costCounters")
      .withIndex("by_projectId_and_period", (q) =>
        q.eq("projectId", projectId).eq("period", period)
      )
      .unique();

    const currentCost = existing?.costUsd ?? 0;
    const newCost = currentCost + incrementUsd;

    if (newCost > maxCost) {
      return { allowed: false, currentCost };
    }

    if (existing) {
      await ctx.db.patch(existing._id, {
        costUsd: newCost,
        updatedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("costCounters", {
        projectId,
        period,
        costUsd: incrementUsd,
        updatedAt: Date.now(),
      });
    }

    return { allowed: true, currentCost: newCost };
  },
});

/**
 * Add the cost of a finished call to every counter it belongs to. Never refuses, because the money is
 * already spent, and writes all counters in one transaction so they cannot drift apart.
 */
export const recordCost = mutation({
  args: {
    serverSecret: v.string(),
    projectId: v.id("projects"),
    periods: v.array(v.string()),
    costUsd: v.number(),
  },
  handler: async (ctx, { serverSecret, projectId, periods, costUsd }) => {
    requireServer(serverSecret);
    const updatedAt = Date.now();
    for (const period of periods) {
      const existing = await ctx.db
        .query("costCounters")
        .withIndex("by_projectId_and_period", (q) =>
          q.eq("projectId", projectId).eq("period", period)
        )
        .unique();
      if (existing) {
        await ctx.db.patch(existing._id, { costUsd: existing.costUsd + costUsd, updatedAt });
      } else {
        await ctx.db.insert("costCounters", { projectId, period, costUsd, updatedAt });
      }
    }
  },
});

/**
 * Read current cost for a period without incrementing.
 * Used by the SDK for observe mode or pre-flight checks.
 */
export const getCostCounter = query({
  args: {
    serverSecret: v.string(),
    projectId: v.id("projects"),
    period: v.string(),
  },
  handler: async (ctx, { serverSecret, projectId, period }) => {
    requireServer(serverSecret);
    const existing = await ctx.db
      .query("costCounters")
      .withIndex("by_projectId_and_period", (q) =>
        q.eq("projectId", projectId).eq("period", period)
      )
      .unique();

    return existing?.costUsd ?? 0;
  },
});

/**
 * Reset cost counters for a project. Called at the start of a new day.
 * This is a manual reset — in production, an Inngest cron job would call this.
 */
export const resetDailyCostCounter = mutation({
  args: {
    serverSecret: v.string(),
    projectId: v.id("projects"),
    day: v.string(), // "YYYY-MM-DD"
  },
  handler: async (ctx, { serverSecret, projectId, day }) => {
    requireServer(serverSecret);
    const period = `day:${day}`;
    const existing = await ctx.db
      .query("costCounters")
      .withIndex("by_projectId_and_period", (q) =>
        q.eq("projectId", projectId).eq("period", period)
      )
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, { costUsd: 0, updatedAt: Date.now() });
    }
  },
});

// Counters are only read for the current day or a run in progress, so a row
// nobody has written to for 30 days is never read again.
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 200;

/**
 * Deletes cost counters last written more than 30 days ago, 200 at a time.
 * Schedules itself again while a full batch was removed. Run daily by crons.ts.
 */
export const pruneOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;
    const old = await ctx.db
      .query("costCounters")
      .withIndex("by_updatedAt", (q) => q.lt("updatedAt", cutoff))
      .take(PRUNE_BATCH);
    for (const row of old) await ctx.db.delete(row._id);
    if (old.length === PRUNE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.costCounters.pruneOld, {});
    }
    return old.length;
  },
});
