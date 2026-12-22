import { components } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { projectOwner } from "./billingAccounts";
import { membership, membershipEnded } from "./membership";

/**
 * Who emails about a project go to: its owner. When the owner is no longer in the project's workspace, one of the
 * workspace's owners gets them instead.
 */
export async function projectContact(ctx: QueryCtx, project: Doc<"projects">): Promise<string | undefined> {
  const ownerId = projectOwner(project);
  const organizationId = project.clerkOrgId;
  if (!ownerId || !organizationId || !(await membershipEnded(ctx, organizationId, ownerId)) || (await membership(ctx, organizationId, ownerId))) return ownerId;
  const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
    model: "member",
    where: [{ field: "organizationId", value: organizationId }],
    paginationOpts: { cursor: null, numItems: 200 },
  })) as { page: { userId: string; role?: string }[] };
  return page.find((member) => (member.role ?? "").split(",").some((role) => role.trim() === "owner"))?.userId;
}

/**
 * The email address of a project owner, or null when the account is gone.
 * Owner ids are Better Auth user document ids, so the lookup must use "_id": the adapter
 * does not map "id" to "_id" in where clauses, and an "id" lookup never matches anyone.
 */
export async function ownerEmail(ctx: Pick<ActionCtx, "runQuery">, ownerId: string): Promise<string | null> {
  const owner = (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "_id", value: ownerId }] })) as { email?: string } | null;
  return owner?.email ?? null;
}
