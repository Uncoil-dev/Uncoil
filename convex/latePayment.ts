import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { query } from "./functions";
import { siteBase } from "./alertMessages";
import { billingAccountFor, ownedProjects } from "./billingAccounts";
import { sendEmail } from "./notify";
import { ownerEmail } from "./ownerEmail";
import { renderLatePaymentEmail } from "../src/lib/email-templates";

/** A failure must stand this long before it is emailed, so a payment that works on the next try, or a late Stripe message, causes no email. */
const SETTLE_MS = 10 * 60_000;
const BATCH = 50;

/** The signed-in person's own payment state, for the notice in the dashboard. Null when no payment is open. Holds no Stripe ids. */
export const mine = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const account = await billingAccountFor(ctx, identity.subject);
    // A plan bought for one project before plans moved to the account is still stored on that project.
    const rows = account?.stripeSubscriptionId ? [account] : await ownedProjects(ctx, identity.subject);
    const late = rows.find((row) => row.stripeSubscriptionStatus === "past_due" || row.stripeSubscriptionStatus === "unpaid");
    return late ? { status: late.stripeSubscriptionStatus, planTier: late.planTier, pastDueSince: late.pastDueSince } : null;
  },
});

/** Accounts whose payment failed and who were not emailed about this failure yet. */
export const due = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settled = Date.now() - SETTLE_MS;
    const found: { ownerId: string; since: number }[] = [];
    for await (const account of ctx.db.query("billingAccounts").withIndex("by_stripeSubscriptionStatus", (q) => q.eq("stripeSubscriptionStatus", "past_due"))) {
      const since = account.pastDueSince;
      if (since === undefined || since > settled || account.latePaymentEmailFor === since) continue;
      found.push({ ownerId: account.ownerId, since });
      if (found.length === BATCH) break;
    }
    return found;
  },
});

/** Takes the one email of this failure right before sending. Null when it was already taken, or when the payment has worked since. */
export const claim = internalMutation({
  args: { ownerId: v.string(), since: v.number() },
  handler: async (ctx, { ownerId, since }) => {
    const account = await billingAccountFor(ctx, ownerId);
    if (!account || account.stripeSubscriptionStatus !== "past_due" || account.pastDueSince !== since || account.latePaymentEmailFor === since) return null;
    await ctx.db.patch(account._id, { latePaymentEmailFor: since });
    return { status: account.stripeSubscriptionStatus, planTier: account.planTier, pastDueSince: since };
  },
});

/** Gives the email back when the provider refused it for now, so the next check tries again. */
export const release = internalMutation({
  args: { ownerId: v.string(), since: v.number() },
  handler: async (ctx, { ownerId, since }) => {
    const account = await billingAccountFor(ctx, ownerId);
    if (account?.latePaymentEmailFor === since) await ctx.db.patch(account._id, { latePaymentEmailFor: undefined });
  },
});

/**
 * Emails each person whose payment failed, once per failure. Reads the saved state instead of hooking into the Stripe
 * messages, so their order and repeats do not matter here. An account notice, so it ignores the "Setup help" switch.
 */
export const emailAll = internalAction({
  args: {},
  handler: async (ctx) => {
    for (const { ownerId, since } of await ctx.runQuery(internal.latePayment.due, {})) {
      try {
        const to = await ownerEmail(ctx, ownerId);
        // Taken also without an address, so accounts nobody can reach never hold up the others.
        const state = await ctx.runMutation(internal.latePayment.claim, { ownerId, since });
        if (!state || !to) continue;
        const result = await sendEmail({
          to: [to],
          ...renderLatePaymentEmail({ state, now: Date.now(), origin: siteBase(process.env.SITE_URL || "https://eu.cloud.uncoil.dev") }),
          idempotencyKey: `late-payment-${ownerId}-${since}`,
        });
        if (result.ok) continue;
        console.error("[late-payment] email not sent", ownerId, result.error);
        // Without an answer the email may have gone out, and a refused address stays refused. Only a busy or broken provider is tried again.
        const status = result.status;
        if (!("maybeSent" in result) && status !== undefined && (status === 401 || status === 403 || status === 429 || status >= 500)) await ctx.runMutation(internal.latePayment.release, { ownerId, since });
      } catch (error) {
        console.error("[late-payment] failed", ownerId, error);
      }
    }
  },
});
