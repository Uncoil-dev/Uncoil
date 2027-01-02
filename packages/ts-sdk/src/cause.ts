/** The step an error object left first, and when that step ended. */
const ties = new WeakMap<object, { stepId: string; endedAt: number }>();
const MAX_ERRORS = 10;
let moments = 0;

/** A point in the order of step starts and ends. A clock would put steps of the same millisecond at one moment. */
export const nextMoment = () => ++moments;

/**
 * The type of an error. openai's classes, among others, leave `.name` as "Error", so the class name says which one it was.
 * A class name that a minifier shortened does not end in "Error" or "Exception".
 */
export function errorName(error: unknown): string {
  const { name, constructor } = Object(error) as { name?: unknown; constructor?: { name?: string } };
  if (typeof name === "string" && name && name !== "Error") return name;
  const own = constructor?.name;
  return own && /.(?:Error|Exception)$/.test(own) ? own : "Error";
}

/** The type of what an app's own function threw. A thrown plain object can have any text as its name, such as a person's. */
export const thrownName = (error: unknown) => error instanceof Error ? errorName(error) : "Error";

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

/** What went wrong, in words. An error without a message still gives its name, so a failed step is never blank. */
export function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  // Some libraries throw a plain object with a message, which String() turns into "[object Object]".
  const message = error && typeof error === "object" ? (error as { message?: unknown }).message : undefined;
  return typeof message === "string" && message ? message : String(error);
}

/**
 * The error to describe a failed step with: the error itself, or a stand-in when reading it throws (a broken getter, an object without
 * a text form, a revoked proxy). Only for what is sent: the app always gets its own error.
 */
export function readableError(error: unknown): unknown {
  try {
    errorText(error);
    if (error && typeof error === "object") void [(error as Error).name, (error as Error).stack];
    return error;
  } catch {
    const standIn = new Error("The error could not be read.");
    standIn.stack = undefined;
    try {
      const name: unknown = (error as object).constructor.name;
      if (typeof name === "string" && name) standIn.name = name;
    } catch { /* it has no readable name either */ }
    return standIn;
  }
}
