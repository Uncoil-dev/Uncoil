import { v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { membership } from "./membership";

/**
 * The workspace a new session opens: the one the person was last in while they are still a member of it. Someone who
 * never picked one, or is no longer in it, gets the workspace they joined last. Null is their personal space.
 */
export const forNewSession = internalQuery({
  args: { userId: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { userId }) => {
    const last = await ctx.db.query("lastWorkspaces").withIndex("by_userId", (q) => q.eq("userId", userId)).unique();
    if (last && !last.organizationId) return null;
    if (last?.organizationId && (await membership(ctx, last.organizationId, userId))) return last.organizationId;
    const joined = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: "member",
      where: [{ field: "userId", value: userId }],
      paginationOpts: { cursor: null, numItems: 100 },
    })) as { page: { organizationId: string; createdAt: number }[] };
    return joined.page.sort((a, b) => b.createdAt - a.createdAt)[0]?.organizationId ?? null;
  },
});

/** Without a workspace, and without Personal being picked, nothing is remembered and the next session opens a team. */
export const remember = internalMutation({
  args: { userId: v.string(), organizationId: v.optional(v.string()), pickedPersonal: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { userId, organizationId, pickedPersonal }) => {
    const last = await ctx.db.query("lastWorkspaces").withIndex("by_userId", (q) => q.eq("userId", userId)).unique();
    if (!organizationId && !pickedPersonal) {
      if (last) await ctx.db.delete(last._id);
    } else if (!last) await ctx.db.insert("lastWorkspaces", { userId, organizationId });
    else if (last.organizationId !== organizationId) await ctx.db.patch(last._id, { organizationId });
    return null;
  },
});
