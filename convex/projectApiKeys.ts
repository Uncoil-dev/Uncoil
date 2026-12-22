import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

/**
 * A project has one main key, stored on the project itself, and may have extra keys in `projectApiKeys`.
 * Everything that turns a key into a project goes through `projectForKeyHash`.
 */

/** Extra keys a project may have, on every plan. Quotas count per project, so more keys never mean more data. */
export const MAX_EXTRA_KEYS = 10;
const MAX_KEY_NAME = 60;

/** A key name on one line and within the length limit; empty when nothing is left. */
export function cleanKeyName(name: string) {
  return name.replace(/\s+/g, " ").trim().slice(0, MAX_KEY_NAME).trim();
}

/** Last-used times are shown to the minute at best, so they are written at most this often. */
const LAST_USED_INTERVAL_MS = 10 * 60_000;

/**
 * The project a key hash belongs to, with the `apiKey*` fields of the key that was sent. Callers can therefore check
 * scope and expiry on the result without knowing which kind of key it is. The status always comes from the project,
 * so pausing a project stops all of its keys. Do not write this object back: patch the project by id instead.
 */
export async function projectForKeyHash(ctx: QueryCtx, apiKeyHash: string): Promise<Doc<"projects"> | null> {
  const main = await ctx.db.query("projects").withIndex("by_apiKeyHash", (q) => q.eq("apiKeyHash", apiKeyHash)).unique();
  if (main) return main;
  const key = await ctx.db.query("projectApiKeys").withIndex("by_hash", (q) => q.eq("hash", apiKeyHash)).unique();
  const project = key && (await ctx.db.get(key.projectId));
  if (!key || !project) return null;
  return {
    ...project,
    apiKeyHash: key.hash,
    apiKeyPrefix: key.prefix,
    apiKeyLast4: key.last4,
    apiKeyScope: key.scope,
    apiKeyExpiresAt: key.expiresAt,
    apiKeyCreatedAt: key.createdAt,
    apiKeyLastUsedAt: key.lastUsedAt,
  };
}

/** How the key that `projectForKeyHash` found is named to people. */
export async function keyLabel(ctx: QueryCtx, project: Doc<"projects">) {
  const extra = await ctx.db.query("projectApiKeys").withIndex("by_hash", (q) => q.eq("hash", project.apiKeyHash!)).unique();
  return `${extra ? `the extra key "${extra.name}"` : "the project key"} (ending ${project.apiKeyLast4 ?? "unknown"})`;
}

/** When any key of the project last sent or read something. */
export function lastKeyUse(project: Pick<Doc<"projects">, "apiKeyLastUsedAt" | "extraKeyLastUsedAt">): number | null {
  return Math.max(project.apiKeyLastUsedAt ?? 0, project.extraKeyLastUsedAt ?? 0) || null;
}

/** Stores a last-used time for the key that `projectForKeyHash` found, unless a recent one is stored. */
export async function recordKeyUse(ctx: MutationCtx, project: Doc<"projects">, usedAt: number) {
  if (project.apiKeyLastUsedAt && usedAt - project.apiKeyLastUsedAt < LAST_USED_INTERVAL_MS) return;
  // updatedAt is left alone: it tracks edits to the project, not key traffic.
  const extra = await ctx.db.query("projectApiKeys").withIndex("by_hash", (q) => q.eq("hash", project.apiKeyHash!)).unique();
  if (!extra) return void (await ctx.db.patch(project._id, { apiKeyLastUsedAt: usedAt }));
  await ctx.db.patch(extra._id, { lastUsedAt: usedAt });
  await ctx.db.patch(project._id, { extraKeyLastUsedAt: usedAt });
}
