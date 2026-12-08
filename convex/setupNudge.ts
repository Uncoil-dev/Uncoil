const HOUR = 60 * 60_000;

/** A project is nudged once, between 24 and 72 hours after it was created. */
export const NUDGE_MIN_AGE_MS = 24 * HOUR;
export const NUDGE_MAX_AGE_MS = 72 * HOUR;

export type NudgeCandidate = {
  createdAt: number;
  firstRunAt?: number;
  /** False when the owner unsubscribed from setup emails. Missing means opted in. */
  ownerEmailOptIn?: boolean;
  nudgedAt?: number;
};

/**
 * Returns the projects that are due for a setup nudge: created 24 to 72 hours
 * ago, no run received yet, never nudged, and the owner has not unsubscribed.
 * Pure: no I/O and no email.
 */
export function selectNudgeDue<T extends NudgeCandidate>(projects: readonly T[], now: number): T[] {
  return projects.filter((project) => {
    const age = now - project.createdAt;
    return (
      age >= NUDGE_MIN_AGE_MS &&
      age <= NUDGE_MAX_AGE_MS &&
      project.firstRunAt === undefined &&
      project.nudgedAt === undefined &&
      project.ownerEmailOptIn !== false
    );
  });
}
