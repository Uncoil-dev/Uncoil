import { isSelfHosted, SELF_HOSTED_TIER } from "./self-hosted.ts";

/** Days a paid project keeps paid limits after its first failed payment. */
export const PAST_DUE_GRACE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Timestamp to store for `pastDueSince`: kept while the subscription stays past due, cleared otherwise. */
export function nextPastDueSince(status: string, previous: number | undefined, now: number): number | undefined {
  if (status !== "past_due") return undefined;
  return previous ?? now;
}

/**
 * The plan whose limits apply right now: free once the grace period after a failed payment is over.
 * On a self-hosted copy nobody buys a plan, so every row reads as the self-hosted one. A stored Enterprise plan is kept.
 */
export function effectivePlanTier<T extends string>(planTier: T | undefined, pastDueSince: number | undefined, now: number): T | "free" | typeof SELF_HOSTED_TIER {
  const tier = planTier ?? "free";
  const ended = tier !== "free" && pastDueSince !== undefined && now - pastDueSince >= PAST_DUE_GRACE_DAYS * DAY_MS;
  const counts = ended ? "free" : tier;
  return counts !== "enterprise" && isSelfHosted() ? SELF_HOSTED_TIER : counts;
}

export const TIER_RANK: Record<string, number> = { free: 0, pro: 1, team: 2, [SELF_HOSTED_TIER]: 3, enterprise: 4 };

/** The plan of a workspace owner, as copied onto the workspace's projects made by other people. */
type WorkspacePlan<T> = { ownerId: string; organizationId: string; planTier: T; pastDueSince?: number };
type PlannedProject<T> = { clerkOrgId?: string; planTier?: T; pastDueSince?: number; workspacePlan?: WorkspacePlan<T> };

/** The workspace owner's plan when it is the one a project runs on: it is paid up, bought rather than lifted by self-hosting, at least as good as the project's own, and the project is still in that workspace. */
export function coveringPlan<T extends string>(project: PlannedProject<T>, now: number): WorkspacePlan<T> | null {
  const shared = project.workspacePlan;
  if (!shared || shared.organizationId !== project.clerkOrgId) return null;
  const tier = effectivePlanTier(shared.planTier, shared.pastDueSince, now);
  const own = effectivePlanTier(project.planTier, project.pastDueSince, now);
  return tier !== "free" && tier === shared.planTier && TIER_RANK[tier] >= TIER_RANK[own] ? shared : null;
}

/** Single reader for a project's plan: every limit, gate and display goes through this so the grace and workspace rules apply everywhere. */
export function projectPlanTier<T extends string>(project: PlannedProject<T>, now: number): T | "free" | typeof SELF_HOSTED_TIER {
  return coveringPlan(project, now)?.planTier ?? effectivePlanTier(project.planTier, project.pastDueSince, now);
}
