import type { RegisteredMutation } from "convex/server";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { authComponent } from "./betterAuth/auth";
import { refreshWorkspacePlan } from "./billingAccounts";
import { membershipEnded } from "./membership";

/** Better Auth's database calls these after a row changes. Only memberships are acted on, see `triggers` in betterAuth/auth.ts. */
const triggers = authComponent.triggersApi();
export const onCreate: RegisteredMutation<"internal", { doc: unknown; model: string }, Promise<void>> = triggers.onCreate;
export const onUpdate: RegisteredMutation<"internal", { oldDoc: unknown; newDoc: unknown; model: string }, Promise<void>> = triggers.onUpdate;
export const onDelete: RegisteredMutation<"internal", { doc: unknown; model: string }, Promise<void>> = triggers.onDelete;

/** Runs when someone becomes or stops being an owner of a workspace, since an owner's plan covers its projects. */
export const ownersChanged = internalMutation({
  args: { organizationId: v.string() },
  handler: async (ctx, { organizationId }) => { await refreshWorkspacePlan(ctx, organizationId); },
});

/**
 * Runs in the same transaction that ends a membership, however it ended. From then on the person needs a new
 * invitation: the end is recorded, invitations still open to them are cancelled, and projects they made stay with the
 * workspace. `ownerId` is kept, so a project's plan and usage still count against the same account, unless a workspace
 * owner's plan covers it.
 */
export const record = internalMutation({
  args: { organizationId: v.string(), userId: v.string() },
  handler: async (ctx, { organizationId, userId }): Promise<null> => {
    if (!(await membershipEnded(ctx, organizationId, userId))) {
      await ctx.db.insert("endedMemberships", { organizationId, userId, endedAt: Date.now() });
    }
    const made = await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", userId)).collect();
    for (const project of made) {
      if (project.clerkOrgId === organizationId) await ctx.db.patch(project._id, { clerkUserId: undefined, ownerId: project.ownerId ?? userId });
    }
    await refreshWorkspacePlan(ctx, organizationId);
    const { adapter } = components.betterAuth;
    const user = (await ctx.runQuery(adapter.findOne, { model: "user", where: [{ field: "_id", value: userId }] })) as { email: string } | null;
    if (!user) return null;
    const open = (await ctx.runQuery(adapter.findMany, {
      model: "invitation",
      where: [{ field: "organizationId", value: organizationId }, { field: "email", value: user.email.toLowerCase() }, { field: "status", value: "pending" }],
      paginationOpts: { cursor: null, numItems: 200 },
    })) as { page: { _id: string }[] };
    for (const invite of open.page) {
      await ctx.runMutation(adapter.updateOne, { input: { model: "invitation", where: [{ field: "_id", value: invite._id }], update: { status: "canceled" } } });
    }
    return null;
  },
});
