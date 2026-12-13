import { components } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";

/**
 * The email address of a project owner, or null when the account is gone.
 * Owner ids are Better Auth user document ids, so the lookup must use "_id": the adapter
 * does not map "id" to "_id" in where clauses, and an "id" lookup never matches anyone.
 */
export async function ownerEmail(ctx: Pick<ActionCtx, "runQuery">, ownerId: string): Promise<string | null> {
  const owner = (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "_id", value: ownerId }] })) as { email?: string } | null;
  return owner?.email ?? null;
}
