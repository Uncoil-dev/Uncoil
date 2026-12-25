import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { workspaceOwners } from "./membership";
import { projectPlanTier } from "../src/lib/past-due-grace";

/** The person a project's usage and plan count against: its creator. */
export function projectOwner(project: Pick<Doc<"projects">, "ownerId" | "clerkUserId">) {
  return project.ownerId ?? project.clerkUserId;
}

export function billingAccountFor(ctx: QueryCtx, ownerId: string) {
  return ctx.db.query("billingAccounts").withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId)).unique();
}

/** Every project a person owns, including ones made before ownerId was written. */
export async function ownedProjects(ctx: QueryCtx, ownerId: string) {
  const byOwner = await ctx.db.query("projects").withIndex("by_ownerId", (q) => q.eq("ownerId", ownerId)).collect();
  const legacy = await ctx.db.query("projects").withIndex("by_clerkUserId", (q) => q.eq("clerkUserId", ownerId)).collect();
  const seen = new Set(byOwner.map((project) => project._id));
  return [...byOwner, ...legacy.filter((project) => !seen.has(project._id) && projectOwner(project) === ownerId)];
}

/**
 * The projects that share one monthly span limit with this one, and the plan that sets it. Same rule as getProjectByApiKey,
 * which decides what ingest counts: an account's projects share its plan, a person with no account row shares one Free limit
 * across their Free projects, and a paid project without an account row counts alone.
 */
export async function spanPool(ctx: QueryCtx, project: Doc<"projects">, now: number) {
  const ownerId = projectOwner(project);
  const account = ownerId ? await billingAccountFor(ctx, ownerId) : null;
  if (ownerId && account) return { tier: projectPlanTier(account, now), projects: await ownedProjects(ctx, ownerId) };
  const tier = projectPlanTier(project, now);
  if (!ownerId || tier !== "free") return { tier, projects: [project] };
  return { tier, projects: (await ownedProjects(ctx, ownerId)).filter((owned) => projectPlanTier(owned, now) === "free") };
}

/** Plan fields every project of the account carries, so limits, gates and the billing page read one value per project. */
export function planFields(account: Doc<"billingAccounts"> | null) {
  return {
    planTier: account?.planTier ?? "free",
    pastDueSince: account?.pastDueSince,
    stripeSubscriptionStatus: account?.stripeSubscriptionStatus,
    stripePriceId: account?.stripePriceId,
    subscriptionCurrentPeriodEnd: account?.subscriptionCurrentPeriodEnd,
    cancelAtPeriodEnd: account?.cancelAtPeriodEnd,
  } as const;
}

const TIER_RANK: Record<string, number> = { free: 0, pro: 1, team: 2, enterprise: 3 };

/**
 * The plan a person's new projects count against: the account's plan, or a better plan one of their projects still
 * carries (a plan bought for a project before plans moved to the account, or one set on a project by an admin), so the
 * project cap matches the plan the dashboard shows. Returns the tier and the plan fields a new project starts with.
 */
export function creatorPlan(account: Doc<"billingAccounts"> | null, owned: readonly Doc<"projects">[], now: number) {
  let tier = projectPlanTier({ planTier: account?.planTier, pastDueSince: account?.pastDueSince }, now);
  let fields: ReturnType<typeof planFields> = planFields(account);
  for (const project of owned) {
    const projectTier = projectPlanTier(project, now);
    if ((TIER_RANK[projectTier] ?? 0) <= (TIER_RANK[tier] ?? 0)) continue;
    tier = projectTier;
    fields = { ...planFields(null), planTier: project.planTier ?? "free", pastDueSince: project.pastDueSince, subscriptionCurrentPeriodEnd: project.subscriptionCurrentPeriodEnd };
  }
  return { tier, fields };
}

/** Copies the account's plan onto all of its projects. */
export async function copyPlanToProjects(ctx: MutationCtx, account: Doc<"billingAccounts">) {
  const fields = planFields(account);
  const projects = await ownedProjects(ctx, account.ownerId);
  for (const project of projects) await ctx.db.patch(project._id, { ...fields, updatedAt: Date.now() });
  return projects;
}

/**
 * The plans a workspace can draw on: those of its projects and those of its owners' accounts. The accounts count so
 * that someone who pays before creating a project in the workspace still gets the plan's seats and company sign-in.
 * A plan whose payment is past the grace period counts as Free, as it does for every other limit.
 */
export async function workspaceTiers(ctx: QueryCtx, organizationId: string) {
  const projects = await ctx.db.query("projects").withIndex("by_clerkOrgId", (q) => q.eq("clerkOrgId", organizationId)).take(200);
  const owners = await workspaceOwners(ctx, organizationId);
  const accounts = await Promise.all(owners.map((owner) => billingAccountFor(ctx, owner)));
  const now = Date.now();
  return [...projects, ...accounts].map((row) => projectPlanTier({ planTier: row?.planTier, pastDueSince: row?.pastDueSince }, now));
}

/** The person's account, made on first use. */
export async function ensureBillingAccount(ctx: MutationCtx, ownerId: string) {
  const existing = await billingAccountFor(ctx, ownerId);
  if (existing) return existing;
  const id = await ctx.db.insert("billingAccounts", { ownerId, planTier: "free", updatedAt: Date.now() });
  return (await ctx.db.get(id))!;
}

/** Whether a project's own old plan can move to the account: only when the account has no other plan that still runs. */
export function canAdoptPlan(account: Doc<"billingAccounts"> | null, project: Doc<"projects">) {
  const ended = account?.stripeSubscriptionStatus === "canceled" || account?.stripeSubscriptionStatus === "incomplete_expired";
  return !account?.stripeSubscriptionId || ended || account.stripeSubscriptionId === project.stripeSubscriptionId;
}

/**
 * Moves a subscription that was bought for one project (before plans moved to the account) onto its owner's account.
 * Only when the account has no plan of its own: a second old paid project keeps its subscription where it is, so
 * nothing is lost or switched, and it is logged for a person to sort out. The project loses its Stripe ids only
 * when they moved, so deleting that project no longer ends the plan.
 */
export async function adoptProjectSubscription(ctx: MutationCtx, project: Doc<"projects">) {
  const ownerId = projectOwner(project);
  if (!ownerId) return null;
  const account = await ensureBillingAccount(ctx, ownerId);
  if (project.stripeSubscriptionId && !canAdoptPlan(account, project)) {
    console.error(JSON.stringify({ event: "billing.second_project_subscription", ownerId, projectId: project._id, subscription: project.stripeSubscriptionId }));
    return null;
  }
  if (project.stripeSubscriptionId) {
    await ctx.db.patch(account._id, {
      planTier: project.planTier,
      stripeCustomerId: project.stripeCustomerId,
      stripeSubscriptionId: project.stripeSubscriptionId,
      stripeSubscriptionStatus: project.stripeSubscriptionStatus,
      pastDueSince: project.pastDueSince,
      stripePriceId: project.stripePriceId,
      subscriptionCurrentPeriodEnd: project.subscriptionCurrentPeriodEnd,
      cancelAtPeriodEnd: project.cancelAtPeriodEnd,
      lastStripeEventAt: project.lastStripeEventAt,
      lastStripeEventBySubscription: project.lastStripeEventBySubscription,
      updatedAt: Date.now(),
    });
  } else if (!account.stripeCustomerId && project.stripeCustomerId) {
    await ctx.db.patch(account._id, { stripeCustomerId: project.stripeCustomerId, updatedAt: Date.now() });
  }
  await ctx.db.patch(project._id, { stripeCustomerId: undefined, stripeSubscriptionId: undefined });
  const adopted = (await ctx.db.get(account._id))!;
  await copyPlanToProjects(ctx, adopted);
  return adopted;
}

/**
 * The Stripe subscriptions that must stop when a project is deleted: its monthly AI check level, and an old plan
 * bought for it that cannot move to the owner's account because the account already pays for another one.
 */
export async function subscriptionsToStop(ctx: QueryCtx, project: Doc<"projects">) {
  const ids = project.aiCheckLevelSubscriptionId ? [project.aiCheckLevelSubscriptionId] : [];
  if (!project.stripeSubscriptionId) return ids;
  const ownerId = projectOwner(project);
  const moves = ownerId && canAdoptPlan(await billingAccountFor(ctx, ownerId), project);
  return moves ? ids : [...ids, project.stripeSubscriptionId];
}
