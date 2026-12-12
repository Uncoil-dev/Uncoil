import { v } from "convex/values";
import { query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { canAccessProject } from "./projects";

/** A project's activity mark moves at most once per this many milliseconds. */
export const ACTIVITY_STEP_MS = 60_000;

/**
 * Records that new data reached a project. The mark lives in its own small table and moves at most
 * once a minute, so dashboards that watch it refresh about once a minute while data flows and not
 * at all while the project is quiet, and busy ingest does not rewrite the project document.
 */
export async function touchProjectActivity(ctx: MutationCtx, projectId: Id<"projects">, now = Date.now()) {
  const mark = await ctx.db.query("projectActivity").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
  if (!mark) {
    await ctx.db.insert("projectActivity", { projectId, at: now });
  } else if (now - mark.at >= ACTIVITY_STEP_MS) {
    await ctx.db.patch(mark._id, { at: now });
  }
}

/** When new data last reached the project, to the minute, or null if none has yet. */
export const lastActivity = query({
  // A plain string, so sample projects with made-up ids (the public demo) get null instead of an error.
  args: { projectId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const projectId = ctx.db.normalizeId("projects", args.projectId);
    if (!projectId) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const mark = await ctx.db.query("projectActivity").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).unique();
    return mark?.at ?? null;
  },
});
