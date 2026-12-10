/**
 * How long each plan keeps data. Must match the numbers on the pricing page (pricing-plans.ts);
 * `retention.test.ts` checks that they agree.
 * Enterprise and unknown tiers have no plan limit, so nothing is deleted for them because of their plan.
 */
export const PLAN_RETENTION_DAYS: Readonly<Record<string, number>> = { free: 30, pro: 90, team: 90 };

/** The oldest data a plan keeps, in days; null when the plan sets no limit. */
export function planRetentionDays(tier: string | undefined): number | null {
  return PLAN_RETENTION_DAYS[tier ?? "free"] ?? null;
}

/**
 * Days of data a project really keeps: the plan limit, or a shorter window the project chose itself.
 * A project can never keep more than its plan allows. null means keep everything (the table's 365-day backstop still applies).
 */
export function effectiveRetentionDays(tier: string | undefined, projectDays: number | undefined): number | null {
  const plan = planRetentionDays(tier);
  const own = projectDays !== undefined && Number.isInteger(projectDays) && projectDays >= 1 ? projectDays : null;
  if (plan === null) return own;
  return own === null ? plan : Math.min(plan, own);
}

/**
 * Days a project keeps experiments and their results. Unset means keep them, as before this setting existed;
 * a chosen window is still never longer than the plan's history window.
 */
export function effectiveExperimentRetentionDays(tier: string | undefined, projectDays: number | undefined): number | null {
  if (projectDays === undefined || !Number.isInteger(projectDays) || projectDays < 1) return null;
  const plan = planRetentionDays(tier);
  return plan === null ? projectDays : Math.min(plan, projectDays);
}

/** Groups project ids by the number of days they keep, so each group is one delete. */
export function groupProjectsByRetention(projects: readonly { projectId: string; planTier?: string; retentionDays?: number }[]) {
  const groups = new Map<number, string[]>();
  for (const project of projects) {
    const days = effectiveRetentionDays(project.planTier, project.retentionDays);
    if (days === null) continue;
    groups.set(days, [...(groups.get(days) ?? []), project.projectId]);
  }
  return groups;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A kept run stays this long from the moment it is kept, on every plan, past the normal history window. */
export const KEEP_DAYS = 90;

/**
 * How many runs a project may keep at once, shown on the pricing page and in the docs.
 * Enterprise and unknown tiers get the ceiling the daily purge can carry (MAX_KEPT_RUNS).
 */
export const KEPT_RUN_LIMITS: Readonly<Record<string, number>> = { free: 200, pro: 2000, team: 10000 };
export const MAX_KEPT_RUNS = 10_000;

/** The most runs a plan may keep at once. */
export function keptRunLimit(tier: string | undefined): number {
  return Math.min(KEPT_RUN_LIMITS[tier ?? "free"] ?? MAX_KEPT_RUNS, MAX_KEPT_RUNS);
}

/** Whether a run is kept past the history window right now. */
export function isKept(run: { keepUntil?: number }, now: number): boolean {
  return typeof run.keepUntil === "number" && run.keepUntil > now;
}

/**
 * Whether a run still falls inside the retention window. Mirrors the daily purge (which deletes only what is
 * strictly older than `now - days`), so a run exactly `days` days old is still shown. Timestamps are parsed
 * as instants, so offsets such as `+02:00` do not change the result. Unparsable timestamps and kept runs stay visible.
 */
export function isWithinRetention(run: { createdAt?: string; startedAt: string; keepUntil?: number }, days: number | null, now: number): boolean {
  if (days === null || isKept(run, now)) return true;
  const timestamp = Date.parse(run.createdAt ?? run.startedAt);
  return !Number.isFinite(timestamp) || timestamp >= now - days * DAY_MS;
}

/** Short label for a run's keep state: "Keep run" when it is not kept, else the day it is kept until. */
export function keepLabel(run: { keepUntil?: number } | null | undefined, now: number): string {
  if (!run || !isKept(run, now)) return "Keep run";
  return `Kept to ${new Date(run.keepUntil as number).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
}

/** Pricing and billing line for a plan's kept runs. */
export function keptRunsLine(tier: string): string {
  return `Keep up to ${keptRunLimit(tier).toLocaleString("en-US")} runs for ${KEEP_DAYS} days`;
}
