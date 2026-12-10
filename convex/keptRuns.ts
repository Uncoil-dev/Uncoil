import { roleCanChange } from "./memberRoles";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { canAccessProject } from "./projects";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { KEEP_DAYS, keptRunLimit } from "../src/lib/retention";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Upper bound for counting, above every plan's cap. Rows in keptRuns are tiny, so this stays far below read limits. */
const COUNT_CEILING = 10_001;

/** How many runs the project keeps right now, stopping at `ceiling`. */
export async function countKeptRuns(ctx: QueryCtx, projectId: Id<"projects">, now: number, ceiling = COUNT_CEILING) {
  const kept = await ctx.db
    .query("keptRuns")
    .withIndex("by_projectId_and_keepUntil", (q) => q.eq("projectId", projectId).gt("keepUntil", now))
    .take(ceiling);
  return kept.length;
}

/**
 * Keeps a run for KEEP_DAYS from now, past the plan's normal history window, or lets it go again.
 * Keeping again refreshes the date. A project can keep only as many runs at once as its plan allows.
 */
export const keepRun = mutation({
  args: { projectId: v.id("projects"), runId: v.string(), keep: v.boolean() },
  handler: async (ctx, { projectId, runId, keep }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) throw new Error("Project not found or access denied");
    if (!roleCanChange(project, identity)) throw new Error("Developer access required");
    const run = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
      .unique();
    if (!run) throw new Error("Run not found");
    const row = await ctx.db
      .query("keptRuns")
      .withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId))
      .unique();

    const now = Date.now();
    if (!keep) {
      await ctx.db.patch(run._id, { keepUntil: undefined });
      if (row) await ctx.db.delete(row._id);
      return { keepUntil: null };
    }
    const limit = keptRunLimit(projectPlanTier(project, now));
    if (!(row && row.keepUntil > now) && (await countKeptRuns(ctx, projectId, now, limit)) >= limit) {
      // ConvexError so the message reaches the dashboard in production, where plain errors are hidden.
      throw new ConvexError({ code: "kept_run_limit", message: `Your plan keeps up to ${limit.toLocaleString("en-US")} runs at once. Let one go to keep this one.` });
    }
    const keepUntil = now + KEEP_DAYS * DAY_MS;
    await ctx.db.patch(run._id, { keepUntil });
    if (row) await ctx.db.patch(row._id, { keepUntil });
    else await ctx.db.insert("keptRuns", { projectId, runId, keepUntil });
    return { keepUntil };
  },
});

/** Kept runs right now and the plan's cap, for the billing page. */
export const keptRunUsage = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const now = Date.now();
    return { kept: await countKeptRuns(ctx, projectId, now), limit: keptRunLimit(projectPlanTier(project, now)), keepDays: KEEP_DAYS };
  },
});
