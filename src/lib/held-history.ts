import { PAST_DUE_GRACE_DAYS, projectPlanTier } from "./past-due-grace.ts";
import { planRetentionDays } from "./retention.ts";
import { SELF_HOSTED_TIER } from "./self-hosted.ts";

/** Days a project's older history is kept after its plan drops, so going back to that plan loses nothing. */
export const HELD_HISTORY_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

type PaidTier = "pro" | "team" | "enterprise";
type Tier = PaidTier | "free";
/** The plan a project had, and when the history only that plan keeps may be deleted (the end of a UTC day). */
export type HeldHistory = { planTier: PaidTier; until: number };
type Project = {
  clerkOrgId?: string;
  planTier?: Tier;
  pastDueSince?: number;
  workspacePlan?: { ownerId: string; organizationId: string; planTier: "team" | "enterprise"; pastDueSince?: number };
  heldHistory?: HeldHistory;
};

const historyDays = (tier: Tier | typeof SELF_HOSTED_TIER) => planRetentionDays(tier) ?? Infinity;
const heldFrom = (droppedAt: number) => Math.ceil((droppedAt + HELD_HISTORY_DAYS * DAY_MS) / DAY_MS) * DAY_MS;

/**
 * The longer history a project keeps for now because its plan dropped, or null. Most drops are written down when they
 * happen (withHeldHistory). A late payment is not: its plan stops counting when the 7 days run out, with no message
 * from Stripe, so that date is worked out from the first failed payment.
 */
export function heldHistory(project: Project, now: number): HeldHistory | null {
  const expired = [project, project.workspacePlan].flatMap((plan): HeldHistory[] => {
    if (!plan?.planTier || plan.planTier === "free" || plan.pastDueSince === undefined) return [];
    const ended = plan.pastDueSince + PAST_DUE_GRACE_DAYS * DAY_MS;
    return now >= ended ? [{ planTier: plan.planTier, until: heldFrom(ended) }] : [];
  });
  const days = historyDays(projectPlanTier(project, now));
  const held = [...(project.heldHistory ? [project.heldHistory] : []), ...expired].filter((one) => one.until > now && historyDays(one.planTier) > days);
  // Infinity minus Infinity is NaN, which falls through to the later date.
  return held.sort((a, b) => historyDays(b.planTier) - historyDays(a.planTier) || b.until - a.until)[0] ?? null;
}

/** The plan whose history window decides what is deleted. Every other limit follows projectPlanTier. */
export function historyPlanTier(project: Project, now: number): Tier | typeof SELF_HOSTED_TIER {
  return heldHistory(project, now)?.planTier ?? projectPlanTier(project, now);
}

/**
 * A change to a project's plan or workspace, with the history it has to hold on to. Every write that can lower a
 * project's plan goes through this. A drop starts 30 days; later changes that are not a drop never move that date, and
 * a plan that keeps as much as before clears it.
 */
export function withHeldHistory<Change extends Partial<Project>>(project: Project, change: Change, now: number): Change & { heldHistory: HeldHistory | undefined } {
  const before = projectPlanTier<Tier>(project, now);
  const after = projectPlanTier<Tier>({ ...project, ...change }, now);
  const earlier = heldHistory(project, now);
  let held = earlier ?? undefined;
  if (before !== "free" && before !== SELF_HOSTED_TIER && historyDays(after) < historyDays(before)) {
    held = { planTier: earlier && historyDays(earlier.planTier) > historyDays(before) ? earlier.planTier : before, until: heldFrom(now) };
  }
  return { ...change, heldHistory: held && historyDays(held.planTier) > historyDays(after) ? held : undefined };
}
