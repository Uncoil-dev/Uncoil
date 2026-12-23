import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalAction, internalQuery, mutation, query } from "./functions";
import type { QueryCtx } from "./_generated/server";
import { setNewsletterMembership } from "./newsletterList";

function key(identity: { tokenIdentifier: string }) { return identity.tokenIdentifier; }
export const get = query({ args: {}, handler: async (ctx) => { const identity = await ctx.auth.getUserIdentity(); if (!identity) return null; return ctx.db.query("notificationPreferences").withIndex("by_userKey", (q) => q.eq("userKey", key(identity))).unique(); } });
export const set = mutation({ args: { operational: v.boolean(), product: v.boolean() }, handler: async (ctx, args) => { const identity = await ctx.auth.getUserIdentity(); if (!identity) throw new Error("Authentication required"); const existing = await ctx.db.query("notificationPreferences").withIndex("by_userKey", (q) => q.eq("userKey", key(identity))).unique(); const value = { userKey: key(identity), operational: args.operational, product: args.product, updatedAt: Date.now() }; if (existing) await ctx.db.patch(existing._id, value); else await ctx.db.insert("notificationPreferences", value);
  // "Product updates" is the newsletter, so the switch moves the person in or out of the Resend newsletter segment.
  if ((existing?.product ?? DEFAULT_PREFERENCES.product) !== args.product) {
    await ctx.scheduler.runAfter(0, internal.notificationPreferences.syncNewsletter, { userId: identity.subject });
  }
} });

/**
 * Applies the saved "Product updates" switch to the newsletter segment. It reads the saved value rather than the one
 * passed when the switch was flipped, so quick toggles settle on the last choice. Only a confirmed address is added,
 * so nobody can sign someone else up by registering with their address; taking an address out needs no check.
 */
export const syncNewsletter = internalAction({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const { product } = await ctx.runQuery(internal.notificationPreferences.forUser, { userId });
    const user = (await ctx.runQuery(components.betterAuth.adapter.findOne, { model: "user", where: [{ field: "_id", value: userId }] })) as { email?: string; emailVerified?: boolean } | null;
    if (!user?.email || (product && user.emailVerified !== true)) return;
    const result = await setNewsletterMembership(user.email, product);
    if (!result.ok && !result.skipped) console.error("[newsletter] product updates switch not applied", userId, result.status);
  },
});

/** Defaults match the settings page: setup help on, product updates off. */
export const DEFAULT_PREFERENCES = { operational: true, product: false };

/**
 * Looks up a user's preferences for server-side senders. Rows are keyed by the auth token identifier,
 * which is the Convex site URL (the Better Auth issuer) and the user id joined by "|".
 */
export async function preferencesFor(ctx: Pick<QueryCtx, "db">, userId: string) {
  const row = await ctx.db.query("notificationPreferences").withIndex("by_userKey", (q) => q.eq("userKey", `${process.env.CONVEX_SITE_URL}|${userId}`)).unique();
  return row ? { operational: row.operational, product: row.product } : DEFAULT_PREFERENCES;
}

export const forUser = internalQuery({
  args: { userId: v.string() },
  handler: (ctx, { userId }) => preferencesFor(ctx, userId),
});
