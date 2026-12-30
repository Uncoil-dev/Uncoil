import { actionableFailures, failedOrTimedOut, recoveredFailures } from "./step-fix.ts";

type StepLike = {
  spanId: string; parentSpanId?: string; spanType: string; createdAt: string;
  toolName?: string; input?: string | null; errorType?: string; errorMessage?: string; timedOut?: boolean;
};

const byTime = (a: StepLike, b: StepLike) => a.createdAt.localeCompare(b.createdAt);

/** True when `step`'s error is the one that ended the run: the same error, or one message quoting the other. */
function sameError(step: StepLike, root: StepLike) {
  const [a, b] = [step.errorMessage?.trim() ?? "", root.errorMessage?.trim() ?? ""];
  if (a === b) return (step.errorType ?? "") === (root.errorType ?? "");
  return Math.min(a.length, b.length) >= 8 && (a.includes(b) || b.includes(a));
}

/** True when the step says nothing about its error. OpenTelemetry steps without a text are stored with placeholders. */
const saysNothing = (step: StepLike) =>
  !step.timedOut && ["", "otel_error"].includes(step.errorType ?? "") && ["", "error"].includes(step.errorMessage?.trim() ?? "");

/**
 * The step whose error ended the run. An agent can catch one error and die on another, so the error on the failed
 * root decides: the step that raised it, or the root itself when the agent's own code did. Without a failed root
 * (not sent, or not stored yet), or when the root does not say why it failed, it is the first failure that no retry got past, and `endedRun` is false.
 * Times must share one format, because they are compared as text.
 */
export function endingFailure<T extends StepLike>(spans: T[]): { step: T; endedRun: boolean } | undefined {
  const ids = new Set(spans.map((span) => span.spanId));
  const isRoot = (span: T) => !span.parentSpanId || !ids.has(span.parentSpanId);
  const recovered = recoveredFailures(spans);
  // In a run sent without parents every step looks like a root, so one that a retry got past did not end the run.
  const root = spans.filter((span) => isRoot(span) && failedOrTimedOut(span) && !recovered.has(span.spanId)).sort(byTime).at(-1);
  if (!root || saysNothing(root)) {
    const actionable = actionableFailures(spans);
    const step = spans.filter((span) => actionable.has(span.spanId)).sort(byTime)[0];
    return step && { step, endedRun: false };
  }
  // A step whose parent is not stored yet only looks like the root, and a later root that worked means the run went on.
  const endedRun = !root.parentSpanId && !spans.some((span) => !span.parentSpanId && !failedOrTimedOut(span) && byTime(span, root) > 0);
  const raised = spans.filter((span) => !isRoot(span) && failedOrTimedOut(span) && !recovered.has(span.spanId) && sameError(span, root));
  // The error passes up through each parent; the step furthest down raised it. When several steps failed with much the
  // same text, the one that shares the most of it is meant.
  const lengthOf = (span: T) => span.errorMessage?.trim().length ?? 0;
  const shared = (span: T) => Math.min(lengthOf(span), lengthOf(root));
  const parents = new Set(raised.map((span) => span.parentSpanId));
  return { step: raised.filter((span) => !parents.has(span.spanId)).sort((a, b) => shared(a) - shared(b) || byTime(a, b)).at(-1) ?? root, endedRun };
}

/** True when `step` only repeats the error of `problem`, a step somewhere inside it. Advice about the error then belongs to `problem`. */
export function passesOnError<T extends StepLike>(step: T, problem: T, bySpanId: Map<string, T>): boolean {
  if (!sameError(problem, step)) return false;
  const seen = new Set<string>();
  for (let at = bySpanId.get(problem.parentSpanId ?? ""); at && !seen.has(at.spanId); at = bySpanId.get(at.parentSpanId ?? "")) {
    if (at.spanId === step.spanId) return true;
    seen.add(at.spanId);
  }
  return false;
}
