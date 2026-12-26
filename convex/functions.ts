import * as server from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { membership, membershipEnded } from "./membership";

/**
 * The function builders the app's functions use in place of the generated ones. A sign-in token names the person's
 * workspace and role. In these queries and mutations `ctx.auth.getUserIdentity()` keeps both in step with the current
 * membership: someone whose membership of that workspace ever ended gets the role they have now, or no workspace at all
 * when they are not in it. Everyone else costs one indexed read.
 *
 * Actions are passed through unchanged. They reach project data through queries and mutations, which do the check.
 */
export type { ActionCtx, DatabaseReader, MutationCtx, QueryCtx } from "./_generated/server";
export { action, internalAction } from "./_generated/server";

async function currentIdentity(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  const organizationId = identity?.orgId ?? identity?.org_id;
  if (!identity || typeof organizationId !== "string" || !organizationId) return identity;
  if (!(await membershipEnded(ctx, organizationId, identity.subject))) return identity;
  const member = await membership(ctx, organizationId, identity.subject);
  // Undefined claims read as absent. Both spellings are cleared because the access checks accept either.
  return { ...identity, orgId: undefined, orgRole: undefined, org_id: member ? organizationId : undefined, org_role: member?.role };
}

type Handler = (ctx: QueryCtx, args: unknown) => unknown;

function checked<Builder>(builder: Builder): Builder {
  const build = builder as (definition: unknown) => unknown;
  return ((definition: Handler | { handler: Handler }) => {
    const handler = typeof definition === "function" ? definition : definition.handler;
    const wrapped: Handler = (ctx, args) => handler({ ...ctx, auth: { ...ctx.auth, getUserIdentity: () => currentIdentity(ctx) } }, args);
    return build(typeof definition === "function" ? wrapped : { ...definition, handler: wrapped });
  }) as Builder;
}

export const query = checked(server.query);
export const internalQuery = checked(server.internalQuery);
export const mutation = checked(server.mutation);
export const internalMutation = checked(server.internalMutation);
