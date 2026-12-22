import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { copyPlanToWorkspaces, refreshWorkspacePlan } from "./billingAccounts";

const PAGE = 20;

/**
 * Brings every workspace's projects in line with its owners' plans, a page at a time: first the workspaces of people who
 * pay, then the ones that still carry a plan. Changes are applied as they happen; this covers workspaces that existed
 * before their owner's plan was shared, and a late payment whose 7 days ran out, which nothing announces.
 */
export const refreshAll = internalMutation({
  args: { from: v.union(v.literal("accounts"), v.literal("projects")), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { from, cursor }) => {
    let done: boolean, next: string;
    if (from === "accounts") {
      const { page, isDone, continueCursor } = await ctx.db.query("billingAccounts").paginate({ numItems: PAGE, cursor });
      for (const account of page) if ((account.planTier ?? "free") !== "free") await copyPlanToWorkspaces(ctx, account.ownerId);
      [done, next] = [isDone, continueCursor];
    } else {
      const { page, isDone, continueCursor } = await ctx.db.query("projects").withIndex("by_workspacePlanOwner", (q) => q.gt("workspacePlan.ownerId", undefined)).paginate({ numItems: PAGE, cursor });
      for (const organizationId of new Set(page.map((project) => project.clerkOrgId))) if (organizationId) await refreshWorkspacePlan(ctx, organizationId);
      [done, next] = [isDone, continueCursor];
    }
    if (!done) await ctx.scheduler.runAfter(0, internal.workspacePlans.refreshAll, { from, cursor: next });
    else if (from === "accounts") await ctx.scheduler.runAfter(0, internal.workspacePlans.refreshAll, { from: "projects", cursor: null });
  },
});
