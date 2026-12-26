import { components } from "./_generated/api";
import type { QueryCtx } from "./_generated/server";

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

/** The people who own a workspace. A role can hold several values, separated by commas. */
export async function workspaceOwners(ctx: QueryCtx, organizationId: string) {
  const rows = await rowsBy<Member & { userId: string }>(ctx, "member", "organizationId", organizationId);
  return rows.filter((row) => (row.role ?? "").split(",").some((role) => role.trim() === "owner")).map((row) => row.userId);
}

export type Invitation = { _id: string; organizationId: string; email: string; status: string; inviterId: string; role?: string | null; createdAt?: number; expiresAt?: number };

/** All invitations to a workspace sent to an address, whatever became of them. */
export async function invitationsTo(ctx: QueryCtx, organizationId: string, email: string) {
  const rows = await rowsBy<Invitation>(ctx, "invitation", "email", email.toLowerCase());
  return rows.filter((row) => row.organizationId === organizationId);
}

/** Whether someone's membership of a workspace ever ended. The record stays when they are invited back. */
export async function membershipEnded(ctx: QueryCtx, organizationId: string, userId: string) {
  const row = await ctx.db.query("endedMemberships")
    .withIndex("by_organizationId_and_userId", (q) => q.eq("organizationId", organizationId).eq("userId", userId)).first();
  return row !== null;
}
