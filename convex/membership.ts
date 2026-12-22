import { components } from "./_generated/api";
import type { QueryCtx } from "./_generated/server";

export type Member = { role?: string };

/** Someone's current membership of a workspace, or null when they are not in it. */
export async function membership(ctx: QueryCtx, organizationId: string, userId: string) {
  return (await ctx.runQuery(components.betterAuth.adapter.findOne, {
    model: "member",
    where: [{ field: "userId", value: userId }, { field: "organizationId", value: organizationId }],
  })) as Member | null;
}

/** Whether someone's membership of a workspace ever ended. The record stays when they are invited back. */
export async function membershipEnded(ctx: QueryCtx, organizationId: string, userId: string) {
  const row = await ctx.db.query("endedMemberships")
    .withIndex("by_organizationId_and_userId", (q) => q.eq("organizationId", organizationId).eq("userId", userId)).first();
  return row !== null;
}

export function isWorkspaceOwner(member: { role?: string } | null) {
  return (member?.role ?? "").split(",").some((role) => role.trim() === "owner");
}
