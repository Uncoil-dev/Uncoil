/** Thrown when a traced run starts more steps than its `maxSteps` allows. */
export class StepLimitError extends Error {
  readonly maxSteps: number;
  readonly code = "step_limit_exceeded";
  /** `nested` when the limit belongs to an agent called inside another one, so reaching it does not end the run. */
  constructor(maxSteps: number, readonly nested = false) {
    super(`Step limit reached: the run tried to start step ${maxSteps + 1} but maxSteps is ${maxSteps}.`);
    this.name = "StepLimitError";
    this.maxSteps = maxSteps;
  }
}

/** Counts the steps started under one agent. `outer` is the limit of the agent that called it, which counts them too until it has `ended`. */
export interface StepLimit { readonly max: number; started: number; ended?: boolean; readonly nested?: boolean; readonly outer?: StepLimit }

/** Returns a limit for `maxSteps`, or the outer one (if any) when it is not a positive whole number. */
export function createStepLimit(maxSteps: number | undefined, nested = false, outer?: StepLimit): StepLimit | undefined {
  return typeof maxSteps === "number" && Number.isInteger(maxSteps) && maxSteps > 0 ? { max: maxSteps, started: 0, nested, outer } : outer;
}

/** Counts one more step; throws once an agent has started more than its limit. Steps without a limit pass. */
export function countStep(limit: StepLimit | undefined): void {
  if (!limit) return;
  // A limit that was reached keeps refusing; one of an agent that ended below it lets go of what still runs inside.
  if (!limit.ended || limit.started > limit.max) limit.started += 1;
  if (limit.started > limit.max) throw new StepLimitError(limit.max, limit.nested);
  countStep(limit.outer);
}
