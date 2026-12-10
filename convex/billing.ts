import { v } from "convex/values";
import { internalQuery, mutation, query, type QueryCtx } from "./_generated/server";
import { components } from "./_generated/api";
import { canAccessProject } from "./projects";
import { trialDaysFor } from "../src/lib/checkout-trial";
import { nextPastDueSince, projectPlanTier } from "../src/lib/past-due-grace";
import { AI_CHECK_LEVELS, AI_CHECK_TOPUP_DAYS, memberLimit, memberLimitMessage } from "../src/lib/plan-limits";
import { aiCheckPack } from "../src/lib/ai-check-packs";
import { bucketDailyUsage } from "../src/lib/usage-days";

function requireSyncSecret(value: string) {
  const expected = process.env.STRIPE_SYNC_SECRET;
  if (!expected || value !== expected) throw new Error("Invalid billing sync secret");
}

export const attachCustomer = mutation({
  args: { projectId: v.id("projects"), stripeCustomerId: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const project = await ctx.db.get(args.projectId);
    const orgId = (identity as { orgId?: string; org_id?: string }).orgId ?? (identity as { org_id?: string }).org_id;
    if (!project || (project.clerkUserId !== identity.subject && project.clerkOrgId !== orgId)) {
      throw new Error("Project not found or access denied");
    }
    await ctx.db.patch(args.projectId, { stripeCustomerId: args.stripeCustomerId, updatedAt: Date.now() });
  },
});

export const syncSubscription = mutation({
  args: {
    syncSecret: v.string(),
    projectId: v.optional(v.id("projects")),
    stripeCustomerId: v.string(),
    stripeSubscriptionId: v.optional(v.string()),
    status: v.optional(v.string()),
    stripePriceId: v.optional(v.string()),
    planTier: v.optional(v.union(v.literal("free"), v.literal("pro"), v.literal("team"))),
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    // Webhook deliveries set this so an event for a deleted project is dropped instead of retried.
    ignoreMissing: v.optional(v.boolean()),
    // Stripe event.created (seconds). Subscription updates older than the last applied one are ignored.
    eventCreated: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    let project = args.projectId ? await ctx.db.get(args.projectId) : null;
    if (!project && args.stripeSubscriptionId) {
      project = await ctx.db.query("projects").withIndex("by_stripeSubscriptionId", q => q.eq("stripeSubscriptionId", args.stripeSubscriptionId)).unique();
    }
    if (!project) {
      project = await ctx.db.query("projects").withIndex("by_stripeCustomerId", q => q.eq("stripeCustomerId", args.stripeCustomerId)).unique();
    }
    if (!project) {
      if (args.ignoreMissing) return { synced: false as const };
      throw new Error("Billing project not found");
    }

    // A checkout-completed sync carries no subscription status. It only links the
    // Stripe ids, so it must not overwrite a plan a subscription event already set.
    if (args.status === undefined) {
      await ctx.db.patch(project._id, {
        stripeCustomerId: args.stripeCustomerId,
        ...(args.stripeSubscriptionId ? { stripeSubscriptionId: args.stripeSubscriptionId } : {}),
        updatedAt: Date.now(),
      });
      return;
    }

    const subId = args.stripeSubscriptionId;
    const markers = project.lastStripeEventBySubscription ?? {};
    // Markers are per subscription; projects synced before they existed fall back to the single timestamp.
    const lastApplied = subId ? (markers[subId] ?? (project.stripeSubscriptionId === subId ? project.lastStripeEventAt : undefined)) : project.lastStripeEventAt;
    if (args.eventCreated !== undefined && lastApplied !== undefined && args.eventCreated < lastApplied) {
      return;
    }

    const active = args.status && ["active", "trialing", "past_due"].includes(args.status);
    const nextMarkers = subId && args.eventCreated !== undefined ? { ...markers, [subId]: args.eventCreated } : markers;
    // A finished subscription that is not the current one (an old plan replaced by a new one) only records its marker.
    const isOtherSubscription = subId && project.stripeSubscriptionId && project.stripeSubscriptionId !== subId;
    if (isOtherSubscription && !active) {
      await ctx.db.patch(project._id, { lastStripeEventBySubscription: nextMarkers });
      return;
    }
    await ctx.db.patch(project._id, {
      stripeCustomerId: args.stripeCustomerId,
      stripeSubscriptionId: args.stripeSubscriptionId,
      lastStripeEventBySubscription: nextMarkers,
      stripeSubscriptionStatus: args.status,
      pastDueSince: nextPastDueSince(args.status, project.pastDueSince, Date.now()),
      stripePriceId: args.stripePriceId,
      planTier: active ? (args.planTier ?? project.planTier ?? "free") : "free",
      subscriptionCurrentPeriodEnd: args.currentPeriodEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      ...(args.eventCreated !== undefined ? { lastStripeEventAt: args.eventCreated } : {}),
      updatedAt: Date.now(),
    });
    // A monthly AI check level only works on a paid plan, so it must stop billing once the plan has ended.
    if (args.status === "canceled" && project.aiCheckLevelSubscriptionId) return { synced: true as const, cancelAiCheckLevel: project.aiCheckLevelSubscriptionId };
  },
});

/** Adds a paid AI check pack to a project. Called by the Stripe webhook once a top-up checkout is paid; a repeated event for the same checkout adds nothing. */
export const addAiCheckTopup = mutation({
  args: { syncSecret: v.string(), projectId: v.id("projects"), pack: v.string(), checks: v.optional(v.number()), stripeCheckoutSessionId: v.string(), stripePaymentIntentId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    // The checks recorded at checkout win, so a pack retired while a payment was settling is still honoured.
    const checks = args.checks !== undefined && Number.isInteger(args.checks) && args.checks > 0 ? args.checks : aiCheckPack(args.pack)?.checks;
    if (!checks) {
      console.error(JSON.stringify({ event: "ai_check_topup.unknown_pack", pack: args.pack, session: args.stripeCheckoutSessionId }));
      return { added: false, reason: "unknown-pack" as const };
    }
    if (!(await ctx.db.get(args.projectId))) return { added: false, reason: "project-not-found" as const };
    const existing = await ctx.db.query("aiCheckTopups").withIndex("by_stripeCheckoutSessionId", (q) => q.eq("stripeCheckoutSessionId", args.stripeCheckoutSessionId)).first();
    if (existing) return { added: false, reason: "already-added" as const };
    const now = Date.now();
    await ctx.db.insert("aiCheckTopups", { projectId: args.projectId, checks, remaining: checks, createdAt: now, expiresAt: now + AI_CHECK_TOPUP_DAYS * 86_400_000, stripeCheckoutSessionId: args.stripeCheckoutSessionId, stripePaymentIntentId: args.stripePaymentIntentId });
    return { added: true };
  },
});

/** Takes back the refunded share of a top-up: unused checks drop to what the kept part of the payment still covers. Unknown payments are ignored. */
export const refundAiCheckTopup = mutation({
  args: { syncSecret: v.string(), stripePaymentIntentId: v.string(), refundedShare: v.number() },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    const topup = await ctx.db.query("aiCheckTopups").withIndex("by_stripePaymentIntentId", (q) => q.eq("stripePaymentIntentId", args.stripePaymentIntentId)).first();
    if (!topup) return;
    const kept = Math.floor(topup.checks * (1 - Math.min(1, Math.max(0, args.refundedShare))));
    await ctx.db.patch(topup._id, { remaining: Math.max(0, Math.min(topup.remaining, kept - (topup.checks - topup.remaining))) });
  },
});

/**
 * Syncs a project's monthly AI check level from its own Stripe subscription. The level counts only while that
 * subscription is paid up, and it never touches the plan subscription. Events older than the last one applied are
 * dropped, events from a replaced subscription are ignored, and a second paid level is returned so it can be cancelled.
 */
export const setAiCheckLevel = mutation({
  args: { syncSecret: v.string(), projectId: v.id("projects"), stripeSubscriptionId: v.string(), status: v.string(), level: v.number(), eventCreated: v.optional(v.number()) },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    if (!(AI_CHECK_LEVELS as readonly number[]).includes(args.level)) throw new Error("Unknown AI check level");
    const project = await ctx.db.get(args.projectId);
    if (!project) return { synced: false };
    const paid = args.status === "active";
    const current = project.aiCheckLevelSubscriptionId;
    if (current && current !== args.stripeSubscriptionId) {
      if (!paid) return { synced: true };
      if ((project.aiCheckLevel ?? 0) > 0) return { synced: true, cancelDuplicate: args.stripeSubscriptionId };
    } else if (current && args.eventCreated !== undefined && args.eventCreated < (project.aiCheckLevelEventAt ?? 0)) {
      return { synced: true };
    }
    await ctx.db.patch(project._id, {
      aiCheckLevel: paid ? args.level : 0,
      aiCheckLevelSubscriptionId: args.stripeSubscriptionId,
      ...(args.eventCreated !== undefined ? { aiCheckLevelEventAt: args.eventCreated } : {}),
      updatedAt: Date.now(),
    });
    return { synced: true };
  },
});

const USAGE_RUN_SCAN_LIMIT = 20_000;

/** Spans saved this calendar month (UTC), used for plan-limit meters and upgrade prompts. */
export const getMonthlyUsage = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const runs = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gte("createdAt", monthStart))
      .take(USAGE_RUN_SCAN_LIMIT + 1);
    const truncated = runs.length > USAGE_RUN_SCAN_LIMIT;
    const spans = runs.slice(0, USAGE_RUN_SCAN_LIMIT).reduce((sum, run) => sum + (run.testTrace ? 0 : run.spanCount), 0);
    return { spans, truncated, planTier: projectPlanTier(project, Date.now()), trialAvailable: trialDaysFor(project) > 0 };
  },
});

/** Spans and runs saved per UTC day this month, for the usage chart and its CSV download. */
export const getDailyUsage = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const runs = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gte("createdAt", monthStart))
      .take(USAGE_RUN_SCAN_LIMIT + 1);
    return {
      days: bucketDailyUsage(runs.slice(0, USAGE_RUN_SCAN_LIMIT), now),
      truncated: runs.length > USAGE_RUN_SCAN_LIMIT,
    };
  },
});

/** Member limit for a workspace, from the best plan among its projects (null = unlimited). Read by the invitation check in auth. */
async function orgMemberLimit(ctx: QueryCtx, organizationId: string) {
  const projects = await ctx.db
    .query("projects")
    .withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId))
    .take(200);
  return memberLimit(projects.map((project) => project.planTier));
}

export const memberLimitForOrg = internalQuery({
  args: { organizationId: v.string() },
  handler: (ctx, { organizationId }) => orgMemberLimit(ctx, organizationId),
});

/** Refusal for one more seat, or null when there is room: members plus open, unexpired invitations must stay within the plan. ownOpenInvites are the joiner's own open invitations, already counted. */
export async function seatRefusal(ctx: QueryCtx, organizationId: string, ownOpenInvites = 0) {
  const limit = await orgMemberLimit(ctx, organizationId);
  if (limit === null) return null;
  const rows = async (model: "member" | "invitation") =>
    ((await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model,
      where: [{ field: "organizationId", value: organizationId }],
      paginationOpts: { cursor: null, numItems: 200 },
    })) as { page: { status?: string; expiresAt?: number }[] }).page;
  const members = (await rows("member")).length;
  const now = Date.now();
  const openInvites = (await rows("invitation")).filter(
    (invite) => invite.status === "pending" && (invite.expiresAt === undefined || invite.expiresAt > now),
  ).length;
  // A person joining in place of their own open invitation does not need a second seat.
  return memberLimitMessage(limit, members + openInvites - ownOpenInvites);
}

/** Refusal for a new invitation, or null when there is room. */
export const inviteRefusalForOrg = internalQuery({
  args: { organizationId: v.string() },
  handler: (ctx, { organizationId }) => seatRefusal(ctx, organizationId),
});
