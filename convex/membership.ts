import { components } from "./_generated/api";
import type { QueryCtx } from "./_generated/server";
import { sameMailbox } from "../src/lib/mailbox";

export type Member = { role?: string };

/**
 * Every row of a sign-in table where one indexed field has this value. Better Auth's tables have an index per single
 * field: asking for several fields at once scans the table and stops after about 200 rows, so filter the answer instead.
 */
async function rowsBy<T>(ctx: QueryCtx, model: "member" | "invitation", field: string, value: string) {
  const rows: T[] = [];
  for (let cursor: string | null = null, done = false; !done; ) {
    const page = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model, where: [{ field, value }], paginationOpts: { cursor, numItems: 200 },
    })) as { page: T[]; isDone: boolean; continueCursor: string };
    rows.push(...page.page);
    done = page.isDone;
    cursor = page.continueCursor;
  }
  return rows;
}

/** Someone's current membership of a workspace, or null when they are not in it. */
export async function membership(ctx: QueryCtx, organizationId: string, userId: string) {
  const rows = await rowsBy<Member & { organizationId: string }>(ctx, "member", "userId", userId);
  return rows.find((row) => row.organizationId === organizationId) ?? null;
}

/** Whether a member owns the workspace. A role can hold several values, separated by commas. */
export function isWorkspaceOwner(member: Member | null) {
  return (member?.role ?? "").split(",").some((role) => role.trim() === "owner");
}

/** The people who own a workspace. */
export async function workspaceOwners(ctx: QueryCtx, organizationId: string) {
  const rows = await rowsBy<Member & { userId: string }>(ctx, "member", "organizationId", organizationId);
  return rows.filter(isWorkspaceOwner).map((row) => row.userId);
}

/** The workspaces a person owns, alone or with others. */
export async function ownedWorkspaces(ctx: QueryCtx, userId: string) {
  const rows = await rowsBy<Member & { organizationId: string }>(ctx, "member", "userId", userId);
  return rows.filter(isWorkspaceOwner).map((row) => row.organizationId);
}

/** A workspace's creator joins it in the request that makes it. An invited person joins later: they have to open the invitation first. */
const CREATED_TOGETHER_MS = 10_000;

/**
 * The person who created a workspace, while they are still an owner of it; null otherwise. Someone who accepted an
 * invitation, as an owner or not, is never the creator, and neither is a creator who left and was invited back.
 */
export async function workspaceCreator(ctx: QueryCtx, organizationId: string): Promise<string | null> {
  const workspace = (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "organization", where: [{ field: "_id", value: organizationId }] })) as { createdAt: number } | null;
  if (!workspace) return null;
  const members = await rowsBy<Member & { userId: string; createdAt: number }>(ctx, "member", "organizationId", organizationId);
  return members.find((member) => isWorkspaceOwner(member) && member.createdAt - workspace.createdAt < CREATED_TOGETHER_MS)?.userId ?? null;
}

export type Invitation = { _id: string; organizationId: string; email: string; status: string; inviterId: string; role?: string | null; createdAt?: number; expiresAt?: number };

/** All invitations to a workspace sent to an address, in any spelling of it, whatever became of them. */
export async function invitationsTo(ctx: QueryCtx, organizationId: string, email: string) {
  const rows = await rowsBy<Invitation>(ctx, "invitation", "organizationId", organizationId);
  return rows.filter((row) => sameMailbox(row.email, email));
}

/** Whether someone's membership of a workspace ever ended. The record stays when they are invited back. */
export async function membershipEnded(ctx: QueryCtx, organizationId: string, userId: string) {
  const row = await ctx.db.query("endedMemberships")
    .withIndex("by_organizationId_and_userId", (q) => q.eq("organizationId", organizationId).eq("userId", userId)).first();
  return row !== null;
}
