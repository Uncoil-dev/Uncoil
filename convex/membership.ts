import { components } from "./_generated/api";
import type { QueryCtx } from "./_generated/server";

export type Member = { role?: string };

/** A workspace's creator joins it in the request that makes it. An invited person joins later: they have to open the invitation first. */
const CREATED_TOGETHER_MS = 10_000;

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

/**
 * The person who created a workspace, while they are still an owner of it; null otherwise. Someone who accepted an
 * invitation, as an owner or not, is never the creator, and neither is a creator who left and was invited back.
 */
export async function workspaceCreator(ctx: QueryCtx, organizationId: string): Promise<string | null> {
  const { adapter } = components.betterAuth;
  const workspace = (await ctx.runQuery(adapter.findOne, { model: "organization", where: [{ field: "_id", value: organizationId }] })) as { createdAt: number } | null;
  if (!workspace) return null;
  const { page: members } = (await ctx.runQuery(adapter.findMany, {
    model: "member",
    where: [{ field: "organizationId", value: organizationId }],
    paginationOpts: { cursor: null, numItems: 200 },
  })) as { page: { userId: string; role?: string; createdAt: number }[] };
  return members.find((member) => isWorkspaceOwner(member) && member.createdAt - workspace.createdAt < CREATED_TOGETHER_MS)?.userId ?? null;
}
