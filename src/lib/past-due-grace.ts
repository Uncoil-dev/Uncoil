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

/** Single reader for a project's plan: every limit, gate and display goes through this so the grace rule applies everywhere. */
export function projectPlanTier<T extends string>(project: { planTier?: T; pastDueSince?: number }, now: number): T | "free" | typeof SELF_HOSTED_TIER {
  return effectivePlanTier(project.planTier, project.pastDueSince, now);
}
