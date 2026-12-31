/** The step an error object left first, and when that step ended. */
const ties = new WeakMap<object, { stepId: string; endedAt: number }>();
const MAX_ERRORS = 10;
let moments = 0;

/** A point in the order of step starts and ends. A clock would put steps of the same millisecond at one moment. */
export const nextMoment = () => ++moments;

/**
 * The step that raised the error in `cause`, when an agent throws its own error over a step's. Ties `error` to `stepId`,
 * the step it leaves now. An error that a step inside already threw only passes through, so it stays tied to that step.
 * One tied to a step that ended before this one began (`startedAt`) is thrown again, as a shared error object is.
 */
export function causeStepId(error: unknown, stepId: string, startedAt: number): string | undefined {
  try {
    if (!error || typeof error !== "object") return undefined;
    const tied = ties.get(error);
    if (tied && tied.endedAt > startedAt) return undefined;
    ties.set(error, { stepId, endedAt: nextMoment() });
    let at = (error as { cause?: unknown }).cause;
    for (let depth = 0; at && typeof at === "object" && at !== error && depth < MAX_ERRORS; depth++) {
      const found = ties.get(at);
      if (found) return found.stepId;
      at = (at as { cause?: unknown }).cause;
    }
  } catch { /* an error that cannot be read has no known cause */ }
  return undefined;
}
