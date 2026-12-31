import { failedStepIds } from "./failed-steps.ts";
import { actionableFailures, failedOrTimedOut, recoveredFailures } from "./step-fix.ts";

type StepLike = {
  spanId: string; parentSpanId?: string; spanType: string; createdAt: string;
  toolName?: string; input?: string | null; errorType?: string; errorMessage?: string; timedOut?: boolean; latencyMs?: number;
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

/** Errors that code raises by accident. The agent's own code crashed, whatever its steps did before. */
const OWN_CRASH = /^(?:Type|Key|Attribute|Name|Reference|Index|UnboundLocal|Range|Syntax|JSONDecode|Assertion|ZeroDivision|Recursion)Error$/;
const CANCELLED = /cancel|abort/i;
/** The run ended on a time limit or a cancel of its own, which cuts off whatever step was busy. */
const cutOff = (root: StepLike) => root.timedOut || /timeout/i.test(root.errorType ?? "") || CANCELLED.test(root.errorType ?? "");

/**
 * The step behind a run's error that has other words than any step's, such as "gave up after 3 tries". Agents wrap a
 * tool's error in their own, so it is the step that failed last, with nothing started after it. Among steps that ran
 * side by side it is the one that failed first. An error that the agent went on from is not the one that ended the run.
 */
function wrappedFailure<T extends StepLike>(spans: T[], root: T, recovered: Set<string>): T | undefined {
  if (!root.errorMessage?.trim() || OWN_CRASH.test(root.errorType ?? "") || cutOff(root)) return undefined;
  const start = (span: T) => Date.parse(span.createdAt.replace(" ", "T"));
  const end = (span: T) => start(span) + (Number(span.latencyMs) || 0);
  const origins = failedStepIds(spans, failedOrTimedOut);
  const failed = spans.filter((span) => origins.has(span.spanId) && span !== root && !recovered.has(span.spanId) && !CANCELLED.test(span.errorType ?? ""));
  const wentOnAt = Math.max(...spans.filter((span) => !failedOrTimedOut(span)).map(start));
  const last = failed.filter((span) => wentOnAt <= end(span)).sort((a, b) => start(a) - start(b)).at(-1);
  return last && failed.filter((span) => span === last || end(span) > start(last)).sort((a, b) => end(a) - end(b))[0];
}

/**
 * The step whose error ended the run. An agent can catch one error and die on another, so the error on the failed
 * root decides: the step that raised it, the step whose error the agent wrapped in its own, or the root itself when the
 * agent's own code did. Without a failed root (not sent, or not stored yet), or when the root does not say why it
 * failed, it is the first failure that no retry got past, and `endedRun` is false.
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
  return { step: raised.filter((span) => !parents.has(span.spanId)).sort((a, b) => shared(a) - shared(b) || byTime(a, b)).at(-1) ?? wrappedFailure(spans, root, recovered) ?? root, endedRun };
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
