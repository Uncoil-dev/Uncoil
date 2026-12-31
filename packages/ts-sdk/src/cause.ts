const stepIds = new WeakMap<object, string>();
const MAX_ERRORS = 10;

/**
 * The step that raised the error in `cause`, when an agent throws its own error over a step's. Ties `error` to `stepId`,
 * the step it leaves now. An error that a step inside already threw only passes through, so it stays tied to that step.
 */
export function causeStepId(error: unknown, stepId: string): string | undefined {
  try {
    if (!error || typeof error !== "object" || stepIds.has(error)) return undefined;
    stepIds.set(error, stepId);
    let at = (error as { cause?: unknown }).cause;
    for (let depth = 0; at && typeof at === "object" && at !== error && depth < MAX_ERRORS; depth++) {
      const id = stepIds.get(at);
      if (id) return id;
      at = (at as { cause?: unknown }).cause;
    }
  } catch { /* an error that cannot be read has no known cause */ }
  return undefined;
}
