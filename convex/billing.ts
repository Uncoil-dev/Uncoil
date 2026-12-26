import { v } from "convex/values";
import { internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./functions";
import type { Doc, Id } from "./_generated/dataModel";
import { adoptProjectSubscription, billingAccountFor, canAdoptPlan, copyPlanToProjects, ensureBillingAccount, ownedProjects, ownedWorkspaceProjects, planFields, planProjects, projectOwner, projectPayer, workspacePlanFor, workspaceTiers } from "./billingAccounts";
import { components } from "./_generated/api";
import { canAccessProject, canAdminProject } from "./projects";
import { trialDaysFor } from "../src/lib/checkout-trial";
import { planHeld } from "../src/lib/plan-status";
import { heldHistory } from "../src/lib/held-history";
import { TIER_RANK, coveringPlan, effectivePlanTier, nextPastDueSince, projectPlanTier } from "../src/lib/past-due-grace";
import { effectiveRetentionDays } from "../src/lib/retention";
import { AI_CHECK_LEVELS, AI_CHECK_TOPUP_DAYS, memberLimit, memberLimitMessage } from "../src/lib/plan-limits";
import { aiCheckPack } from "../src/lib/ai-check-packs";
import { maxProjects } from "../src/lib/free-plan-limits";
import { monthStartIso } from "./monthlySpans";
import { bucketDailyUsage } from "../src/lib/usage-days";

function requireSyncSecret(value: string) {
  const expected = process.env.STRIPE_SYNC_SECRET;
  if (!expected || value !== expected) throw new Error("Invalid billing sync secret");
}

/** Links a Stripe customer the server just created to a person's account. Server routes only: the customer decides where Stripe events land. */
export const attachCustomer = mutation({
  args: { syncSecret: v.string(), ownerId: v.string(), stripeCustomerId: v.string() },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    const account = await ensureBillingAccount(ctx, args.ownerId);
    if (account.stripeCustomerId) return;
    await ctx.db.patch(account._id, { stripeCustomerId: args.stripeCustomerId, updatedAt: Date.now() });
  },
});

function isRunning(plan: { stripeSubscriptionId?: string; stripeSubscriptionStatus?: string } | null) {
  return Boolean(plan?.stripeSubscriptionId) && planHeld(plan?.stripeSubscriptionStatus);
}

async function myBillingAccount(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  let account = await billingAccountFor(ctx, identity.subject);
  // A plan bought for one project before plans moved to the account still counts until its next Stripe event moves it.
  // A running plan always wins over an ended one, wherever each is stored, so nobody is sold a second plan.
  const projects = isRunning(account) ? [] : await ownedProjects(ctx, identity.subject);
  const running = projects.find(isRunning);
  const legacy = running ?? (account?.stripeSubscriptionId ? undefined : projects.find((project) => project.stripeSubscriptionId));
  if (legacy) account = { ...(account ?? { _id: undefined as never, _creationTime: 0, ownerId: identity.subject, updatedAt: 0 }), ...planFields(null), ...legacyFields(legacy), stripeCustomerId: (running && legacy.stripeCustomerId) ?? account?.stripeCustomerId ?? legacy.stripeCustomerId };
  return {
    ownerId: identity.subject,
    planTier: projectPlanTier({ planTier: account?.planTier, pastDueSince: account?.pastDueSince }, Date.now()),
    stripeCustomerId: account?.stripeCustomerId ?? null,
    stripeSubscriptionId: account?.stripeSubscriptionId ?? null,
    stripeSubscriptionStatus: account?.stripeSubscriptionStatus ?? null,
    cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
    subscriptionCurrentPeriodEnd: account?.subscriptionCurrentPeriodEnd ?? null,
    trialAvailable: trialDaysFor(account) > 0,
  };
}

/** The signed-in person's plan and Stripe ids, for the web server's checkout, portal and claim routes. Pages use getMyPlan. */
export const getMyBillingAccount = query({ args: {}, handler: myBillingAccount });

/** The signed-in person's plan as the billing and checkout pages show it, without the Stripe ids. */
export const getMyPlan = query({
  args: {},
  handler: async (ctx) => {
    const account = await myBillingAccount(ctx);
    if (!account) return null;
    const { stripeCustomerId, stripeSubscriptionId, ...shown } = account;
    // An ended subscription cannot be changed in the portal, so those people go through checkout again, as the checkout route allows.
    const hasSubscription = Boolean(stripeSubscriptionId) && planHeld(shown.stripeSubscriptionStatus);
    return { ...shown, hasCustomer: Boolean(stripeCustomerId), hasSubscription };
  },
});

function legacyFields(project: Doc<"projects">) {
  return {
    planTier: project.planTier,
    pastDueSince: project.pastDueSince,
    stripeCustomerId: project.stripeCustomerId,
    stripeSubscriptionId: project.stripeSubscriptionId,
    stripeSubscriptionStatus: project.stripeSubscriptionStatus,
    stripePriceId: project.stripePriceId,
    subscriptionCurrentPeriodEnd: project.subscriptionCurrentPeriodEnd,
    cancelAtPeriodEnd: project.cancelAtPeriodEnd,
  };
}

/** Finds the account a Stripe event belongs to: by subscription, then customer, then the person named at checkout, then an older project-linked plan. */
async function accountForEvent(ctx: MutationCtx, args: { ownerId?: string; projectId?: Id<"projects">; stripeCustomerId: string; stripeSubscriptionId?: string }) {
  const bySubscription = args.stripeSubscriptionId
    ? await ctx.db.query("billingAccounts").withIndex("by_stripeSubscriptionId", (q) => q.eq("stripeSubscriptionId", args.stripeSubscriptionId)).first()
    : null;
  if (bySubscription) return bySubscription;
  if (args.ownerId) return ensureBillingAccount(ctx, args.ownerId);
  // A plan bought for one project before plans moved to the account.
  let project = args.projectId ? await ctx.db.get(args.projectId) : null;
  if (!project && args.stripeSubscriptionId) {
    project = await ctx.db.query("projects").withIndex("by_stripeSubscriptionId", (q) => q.eq("stripeSubscriptionId", args.stripeSubscriptionId)).first();
  }
  if (project) return adoptProjectSubscription(ctx, project);
  return ctx.db.query("billingAccounts").withIndex("by_stripeCustomerId", (q) => q.eq("stripeCustomerId", args.stripeCustomerId)).first();
}

export const syncSubscription = mutation({
  args: {
    syncSecret: v.string(),
    // The person who bought the plan (new checkouts). Older plans carry the project they were bought for instead.
    ownerId: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
    stripeCustomerId: v.string(),
    stripeSubscriptionId: v.optional(v.string()),
    status: v.optional(v.string()),
    stripePriceId: v.optional(v.string()),
    planTier: v.optional(v.union(v.literal("free"), v.literal("pro"), v.literal("team"))),
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
    // Webhook deliveries set this so an event for a deleted account is dropped instead of retried.
    ignoreMissing: v.optional(v.boolean()),
    // Stripe event.created (seconds), sent only by callers that pass on what the event says. Those updates are ignored
    // when older than the last applied one. A caller that just read the subscription from Stripe leaves it out.
    eventCreated: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    const account = await accountForEvent(ctx, args);
    if (!account) {
      if (args.ignoreMissing) return { synced: false as const };
      throw new Error("Billing project not found");
    }

    // A checkout-completed sync carries no subscription status. It only links the
    // Stripe ids, so it must not overwrite a plan a subscription event already set, or point
    // the account back at an older subscription when it arrives late.
    if (args.status === undefined) {
      await ctx.db.patch(account._id, {
        stripeCustomerId: args.stripeCustomerId,
        ...(account.stripeSubscriptionId ? {} : { stripeSubscriptionId: args.stripeSubscriptionId }),
        updatedAt: Date.now(),
      });
      return { synced: true as const, cancelAiCheckLevels: [] as string[] };
    }

    const subId = args.stripeSubscriptionId;
    const markers = account.lastStripeEventBySubscription ?? {};
    const lastApplied = subId ? (markers[subId] ?? (account.stripeSubscriptionId === subId ? account.lastStripeEventAt : undefined)) : account.lastStripeEventAt;
    if (args.eventCreated !== undefined && lastApplied !== undefined && args.eventCreated < lastApplied) {
      return { synced: true as const, cancelAiCheckLevels: [] as string[] };
    }

    const active = args.status && ["active", "trialing", "past_due"].includes(args.status);
    const nextMarkers = subId && args.eventCreated !== undefined ? { ...markers, [subId]: args.eventCreated } : markers;
    // A finished subscription that is not the current one (an old plan replaced by a new one) only records its marker.
    const isOtherSubscription = subId && account.stripeSubscriptionId && account.stripeSubscriptionId !== subId;
    // A second live subscription never replaces the one the account is on; it is logged for a person to sort out.
    const accountLive = account.stripeSubscriptionStatus && ["active", "trialing", "past_due"].includes(account.stripeSubscriptionStatus);
    if (isOtherSubscription && active && accountLive) console.error(JSON.stringify({ event: "billing.second_subscription", ownerId: account.ownerId, subscription: subId }));
    if (isOtherSubscription && (!active || accountLive)) {
      await ctx.db.patch(account._id, { lastStripeEventBySubscription: nextMarkers });
      // The caller can check at Stripe whether the plan in the way has ended without us knowing yet.
      return { synced: true as const, cancelAiCheckLevels: [] as string[], ...(active ? { blockedBy: account.stripeSubscriptionId } : {}) };
    }
    await ctx.db.patch(account._id, {
      stripeCustomerId: args.stripeCustomerId,
      stripeSubscriptionId: args.stripeSubscriptionId,
      lastStripeEventBySubscription: nextMarkers,
      stripeSubscriptionStatus: args.status,
      pastDueSince: nextPastDueSince(args.status, account.pastDueSince, Date.now()),
      stripePriceId: args.stripePriceId,
      planTier: active ? (args.planTier ?? account.planTier ?? "free") : "free",
      subscriptionCurrentPeriodEnd: args.currentPeriodEnd,
      cancelAtPeriodEnd: args.cancelAtPeriodEnd,
      ...(args.eventCreated !== undefined ? { lastStripeEventAt: args.eventCreated } : {}),
      updatedAt: Date.now(),
    });
    const covered = await ctx.db.query("projects").withIndex("by_workspacePlanOwner", (q) => q.eq("workspacePlan.ownerId", account.ownerId)).collect();
    await copyPlanToProjects(ctx, (await ctx.db.get(account._id))!);
    // A monthly AI check level only works on a paid plan. It stops with a cancelled plan. After any other drop it runs out
    // at the end of its paid month, so a late payment that still arrives brings it back.
    const cancelAiCheckLevels: string[] = [];
    const endAiCheckLevels: string[] = [];
    const resumeAiCheckLevels: string[] = [];
    const onThisPlan = new Set([...(await ownedProjects(ctx, account.ownerId)), ...covered].map((project) => project._id));
    // The other workspace projects are looked at too: this change may have just covered one, and a message that is sent
    // again after a failure no longer finds the ones it uncovered the first time.
    for (const _id of new Set([...onThisPlan, ...(await ownedWorkspaceProjects(ctx, account.ownerId)).map((project) => project._id)])) {
      const project = await ctx.db.get(_id);
      if (!project?.aiCheckLevelSubscriptionId) continue;
      const change = aiCheckLevelChange(project, Date.now());
      if (args.status === "canceled" && onThisPlan.has(_id) && projectPlanTier(project, Date.now()) === "free") cancelAiCheckLevels.push(project.aiCheckLevelSubscriptionId);
      else if (change === "end") endAiCheckLevels.push(project.aiCheckLevelSubscriptionId);
      else if (change === "resume") resumeAiCheckLevels.push(project.aiCheckLevelSubscriptionId);
    }
    return { synced: true as const, cancelAiCheckLevels, endAiCheckLevels, resumeAiCheckLevels };
  },
});

/**
 * What should happen to a project's paid monthly AI check level. On Free it adds nothing, so it must not renew ("end").
 * Once a plan covers the project again, a level we stopped that way goes on ("resume"). One the customer stopped does not.
 * A level with a late payment can still charge, so on Free that one must end too.
 */
function aiCheckLevelChange(project: Doc<"projects">, now: number): "end" | "resume" | null {
  if (!project.aiCheckLevelSubscriptionId) return null;
  const free = projectPlanTier(project, now) === "free";
  if (project.aiCheckLevelUnpaid) return free ? "end" : null;
  if (!project.aiCheckLevel) return null;
  if (free === Boolean(project.aiCheckLevelStoppedOnFree)) return null;
  return free ? "end" : "resume";
}

/** One page of the AI check level subscriptions to end or resume, for the web app's nightly job. */
export const aiCheckLevelChanges = query({
  args: { syncSecret: v.string(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { syncSecret, cursor }) => {
    requireSyncSecret(syncSecret);
    const page = await ctx.db.query("projects").paginate({ numItems: 200, cursor });
    const now = Date.now();
    const ids = (change: "end" | "resume") => page.page.flatMap((project) => (aiCheckLevelChange(project, now) === change ? [project.aiCheckLevelSubscriptionId!] : []));
    return { end: ids("end"), resume: ids("resume"), continueCursor: page.isDone ? null : page.continueCursor };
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
    const used = (topup.kept ?? topup.checks) + (topup.owed ?? 0) - topup.remaining;
    await ctx.db.patch(topup._id, { kept, remaining: Math.max(0, kept - used), owed: Math.max(0, used - kept) });
  },
});

/**
 * Syncs a project's monthly AI check level from its own Stripe subscription. The level counts only while that
 * subscription is paid up, and it never touches the plan subscription. Events older than the last one applied are
 * dropped, events from a replaced subscription are ignored, and a second paid level is returned so it can be cancelled.
 */
export const setAiCheckLevel = mutation({
  args: { syncSecret: v.string(), projectId: v.id("projects"), stripeSubscriptionId: v.string(), status: v.string(), level: v.number(), stoppedOnFree: v.optional(v.boolean()), eventCreated: v.optional(v.number()) },
  handler: async (ctx, args) => {
    requireSyncSecret(args.syncSecret);
    if (!(AI_CHECK_LEVELS as readonly number[]).includes(args.level)) throw new Error("Unknown AI check level");
    const project = await ctx.db.get(args.projectId);
    if (!project) {
      // Paid for just before the project was deleted: the deletion could not know about it, so the caller has to stop it.
      const deletion = await ctx.db.query("projectDeletions").withIndex("by_deletedProjectId", (q) => q.eq("deletedProjectId", args.projectId)).first();
      return { synced: false, projectDeleted: deletion !== null };
    }
    const paid = args.status === "active";
    const current = project.aiCheckLevelSubscriptionId;
    if (current && current !== args.stripeSubscriptionId) {
      if (!paid) return { synced: true };
      if ((project.aiCheckLevel ?? 0) > 0) return { synced: true, cancelDuplicate: args.stripeSubscriptionId, blockedBy: current };
    } else if (current && args.eventCreated !== undefined && args.eventCreated < (project.aiCheckLevelEventAt ?? 0)) {
      return { synced: true };
    }
    await ctx.db.patch(project._id, {
      aiCheckLevel: paid ? args.level : 0,
      aiCheckLevelSubscriptionId: args.stripeSubscriptionId,
      aiCheckLevelStoppedOnFree: args.stoppedOnFree || undefined,
      aiCheckLevelUnpaid: ["past_due", "unpaid"].includes(args.status) || undefined,
      ...(args.eventCreated !== undefined ? { aiCheckLevelEventAt: args.eventCreated } : {}),
      updatedAt: Date.now(),
    });
    // The plan may have changed while this message was on its way, so the caller is told what the level needs now.
    return { synced: true, change: aiCheckLevelChange((await ctx.db.get(project._id))!, Date.now()) };
  },
});

const USAGE_RUN_SCAN_LIMIT = 20_000;
/** Runs the fallback may read in total while a project's counter is still being built; keeps the read under Convex's 16 MB limit. */
export const USAGE_FALLBACK_RUN_BUDGET = 3_000;

/**
 * Spans saved this calendar month (UTC) by each of the given projects. Test traces are free. Reads the kept
 * monthly counters; a project whose counter is still being built is counted from a small sample of its runs and
 * reported as truncated, so the page loads and the number catches up within minutes. Pass one `budget` to several
 * calls in the same query to share the sample size between them.
 */
export async function monthSpans(ctx: QueryCtx, projects: Doc<"projects">[], budget = { runs: USAGE_FALLBACK_RUN_BUDGET }) {
  const monthStart = monthStartIso();
  let truncated = false;
  const perProject = new Map<string, number>();
  for (const project of projects) {
    const row = await ctx.db.query("monthlySpans").withIndex("by_projectId_and_monthStart", (q) => q.eq("projectId", project._id).eq("monthStart", monthStart)).unique();
    if (row?.complete) {
      perProject.set(project._id, row.spans);
      continue;
    }
    const limit = Math.min(USAGE_RUN_SCAN_LIMIT, budget.runs);
    const runs = limit > 0 ? await ctx.db.query("agentRuns").withIndex("by_projectId_createdAt", (q) => q.eq("projectId", project._id).gte("createdAt", monthStart)).take(limit + 1) : [];
    budget.runs -= Math.min(runs.length, limit);
    truncated ||= runs.length > limit || (limit === 0);
    perProject.set(project._id, runs.slice(0, limit).reduce((total, run) => total + (run.testTrace ? 0 : run.spanCount), 0));
  }
  return { spans: [...perProject.values()].reduce((a, b) => a + b, 0), perProject, truncated };
}

/** The projects that share one monthly span count with this one. */
async function sharedProjects(ctx: QueryCtx, project: Doc<"projects">, now: number) {
  const payer = projectPayer(project, now);
  return payer ? planProjects(ctx, payer, now) : [project];
}

/** After a plan drop: the date until which runs older than the new plan's history are kept, or null when there are none to lose. */
async function historyToBeDeleted(ctx: QueryCtx, project: Doc<"projects">, now: number) {
  const held = heldHistory(project, now);
  const days = effectiveRetentionDays(projectPlanTier(project, now), project.retentionDays);
  if (!held || days === null || effectiveRetentionDays(held.planTier, project.retentionDays) === days) return null;
  const older = await ctx.db.query("agentRuns")
    .withIndex("by_projectId_keepUntil_createdAt", (q) => q.eq("projectId", project._id).eq("keepUntil", undefined).lt("createdAt", new Date(now - days * 86_400_000).toISOString())).first();
  return older ? { ...held, days } : null;
}

/** Spans saved this calendar month (UTC) across all projects on the same plan as this one, since they share its spans. */
export const getMonthlyUsage = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;
    const now = Date.now();
    const ownerId = projectOwner(project);
    const projects = await sharedProjects(ctx, project, now);
    const usage = await monthSpans(ctx, projects);
    const account = ownerId ? await billingAccountFor(ctx, ownerId) : null;
    return { heldHistory: await historyToBeDeleted(ctx, project, now), spans: usage.spans, projectSpans: usage.perProject.get(projectId) ?? 0, projects: projects.length, truncated: usage.truncated, planTier: projectPlanTier(project, now), trialAvailable: trialDaysFor(account ?? project) > 0,
      // Someone else, an owner of the workspace, pays for the plan this project is on.
      paidByOwner: ![undefined, identity.subject].includes(coveringPlan(project, now)?.ownerId) };
  },
});

/** The signed-in person's plan and this month's shared spans, for the Projects page. */
export const getMyUsage = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const now = Date.now();
    const projects = await planProjects(ctx, identity.subject, now);
    const account = await billingAccountFor(ctx, identity.subject);
    const usage = await monthSpans(ctx, projects);
    const planTier = effectivePlanTier(account?.planTier, account?.pastDueSince, now);
    // The plan of the open workspace's owner, when it covers what this person makes there.
    const shared = typeof identity.org_id === "string" && identity.org_id ? await workspacePlanFor(ctx, identity.org_id, identity.subject, now) : undefined;
    return { planTier, spans: usage.spans, truncated: usage.truncated, projects: projects.length, maxProjects: maxProjects(planTier), status: account?.stripeSubscriptionStatus ?? null,
      // The billing page needs a project this person can manage; without one the Projects page opens the portal itself.
      billingProjectId: projects.find((project) => canAdminProject(project, identity))?._id ?? null,
      hasCustomer: Boolean(account?.stripeCustomerId), hasSubscription: isRunning(account), cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
      workspaceTier: shared && TIER_RANK[shared.planTier] >= TIER_RANK[planTier] ? shared.planTier : null };
  },
});

/** What deleting a project does to the plans around it, for the delete box. Only for people who may delete it. */
export const getDeleteNotice = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    const project = identity && await ctx.db.get(projectId);
    if (!identity || !project || !canAccessProject(project, identity) || !canAdminProject(project, identity)) return null;
    const ownerId = projectOwner(project);
    const account = ownerId ? await billingAccountFor(ctx, ownerId) : null;
    // A plan bought for this project before plans moved to the account: it moves there if it can and stops if it cannot.
    const oldPlan = isRunning(project);
    const moves = oldPlan && ownerId !== undefined && canAdoptPlan(account, project);
    const kept = moves ? project : isRunning(account) ? account : null;
    const onPlan = ownerId === identity.subject ? [...(await ownedProjects(ctx, ownerId)), ...(await planProjects(ctx, ownerId, Date.now()))] : [];
    const last = ownerId === identity.subject && onPlan.every((other) => other._id === projectId);
    return {
      // The person's own plan that goes on charging with no project left.
      planLeft: last && kept && !kept.cancelAtPeriodEnd ? effectivePlanTier(kept.planTier, kept.pastDueSince, Date.now()) : null,
      endsOldPlan: oldPlan && !moves,
      endsAiChecks: Boolean(project.aiCheckLevelSubscriptionId) && (project.aiCheckLevel ?? 0) > 0,
    };
  },
});

/**
 * Spans and runs saved per UTC day this month, for the usage chart and its CSV download. Counts every project on
 * the same plan and skips test traces, the same runs the plan meter (getMonthlyUsage) adds up, so the two always agree.
 */
export const getDailyUsage = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const projects = await sharedProjects(ctx, project, now.getTime());
    const counted: Doc<"agentRuns">[] = [];
    let truncated = false;
    for (const owned of projects) {
      const runs = await ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", owned._id).gte("createdAt", monthStart))
        .take(USAGE_RUN_SCAN_LIMIT + 1);
      truncated ||= runs.length > USAGE_RUN_SCAN_LIMIT;
      counted.push(...runs.slice(0, USAGE_RUN_SCAN_LIMIT).filter((run) => !run.testTrace));
    }
    return { days: bucketDailyUsage(counted, now), truncated };
  },
});

/** Member limit for a workspace, from the best plan it can draw on (null = unlimited). Read by the invitation check in auth. */
async function orgMemberLimit(ctx: QueryCtx, organizationId: string) {
  return memberLimit(await workspaceTiers(ctx, organizationId));
}

/** Member limit of the signed-in person's active workspace, for the seat counter; the same number the invitation check uses. */
export const getMySeatLimit = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    const organizationId = identity?.orgId ?? identity?.org_id;
    if (typeof organizationId !== "string" || !organizationId) return null;
    return { limit: await orgMemberLimit(ctx, organizationId) };
  },
});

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
