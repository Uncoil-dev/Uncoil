import { failedStepIds } from "./failed-steps.ts";
import { actionableFailures, failedOrTimedOut, recoveredFailures } from "./step-fix.ts";

type StepLike = {
  spanId: string; parentSpanId?: string; spanType: string; createdAt: string;
  toolName?: string; input?: string | null; errorType?: string; errorMessage?: string; timedOut?: boolean; latencyMs?: number;
  metadata?: unknown; causeStepId?: string;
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
/** The same, told by the words Python itself uses. A ValueError can also be raised on purpose. */
const OWN_CRASH_WORDS = /^(?:invalid literal for int\(\)|could not convert string to float|(?:not enough|too many) values to unpack|substring not found|Invalid isoformat string|time data .* does not match format|unconverted data remains)/;
const crashed = (root: StepLike) => OWN_CRASH.test(root.errorType ?? "") || OWN_CRASH_WORDS.test(root.errorMessage ?? "");
const CANCELLED = /cancel|abort/i;
/** The run ended on a time limit or a cancel of its own, which cuts off whatever step was busy. */
const cutOff = (root: StepLike) => root.timedOut || /timeout/i.test(root.errorType ?? "") || CANCELLED.test(root.errorType ?? "");

const startOf = (span: StepLike) => Date.parse(span.createdAt.replace(" ", "T"));
const endOf = (span: StepLike) => startOf(span) + (Number(span.latencyMs) || 0);

/** A cancelled step ends just before the run does. */
const LIMIT_SLACK_MS = 100;

/** The id of the step that raised the error this step's own error was made from, as the SDKs record it. */
function causeOf(step: StepLike): string | undefined {
  if (step.causeStepId) return step.causeStepId;
  const { metadata } = step;
  if (typeof metadata === "string" && !metadata.includes('"causeStepId"')) return undefined;
  try {
    const id = (typeof metadata === "string" ? JSON.parse(metadata) : metadata)?.causeStepId;
    return typeof id === "string" ? id : undefined;
  } catch { return undefined; }
}

/** The failed step at the end of the recorded causes. Each agent on the way up can have wrapped the error once more. */
function recordedCause<T extends StepLike>(spans: T[], from: T): T | undefined {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const seen = new Set([from]);
  let at = from;
  for (let next = byId.get(causeOf(at) ?? ""); next && !seen.has(next) && failedOrTimedOut(next); next = byId.get(causeOf(at) ?? "")) seen.add(at = next);
  // A step that was cancelled is where a stop was noticed, not what caused it.
  return at === from || CANCELLED.test(at.errorType ?? "") ? undefined : at;
}

/**
 * The step that used up a time limit set around the whole run. The limit cuts off every step that is busy, also one
 * that only just began, so a step is named only when it is the one step cut off and took most of the run's time.
 */
export function usedUpTime<T extends StepLike>(spans: T[], root: T): T | undefined {
  if (!failedOrTimedOut(root) || CANCELLED.test(root.errorType ?? "") || !cutOff(root)) return undefined;
  const origins = failedStepIds(spans, failedOrTimedOut);
  const cut = spans.filter((span) => span !== root && origins.has(span.spanId) && CANCELLED.test(span.errorType ?? "") && endOf(span) >= endOf(root) - LIMIT_SLACK_MS);
  return cut.length === 1 && Number(cut[0].latencyMs) > Number(root.latencyMs) / 2 ? cut[0] : undefined;
}

const MODEL_CALL = /^(?:llm|llm_call|generation|chat)$/i;

/**
 * The step behind a run's error that has other words than any step's, such as "gave up after 3 tries". Agents wrap a
 * tool's error in their own, so it is the step that failed last, with nothing started after it. Among steps that ran
 * side by side it is the one that failed first. An error that the agent went on from is not the one that ended the run.
 */
function wrappedFailure<T extends StepLike>(spans: T[], root: T, recovered: Set<string>): T | undefined {
  if (!root.errorMessage?.trim() || crashed(root) || cutOff(root)) return undefined;
  const origins = failedStepIds(spans, failedOrTimedOut);
  const failed = spans.filter((span) => origins.has(span.spanId) && span !== root && !recovered.has(span.spanId) && !CANCELLED.test(span.errorType ?? ""));
  const calls = spans.filter((span) => !failedOrTimedOut(span));
  // An agent that returns its failure often has the model put it into words first, so that one call is no sign that it went on.
  const words = root.errorType === "AgentFailed" ? calls.filter((span) => MODEL_CALL.test(span.spanType)).sort(byTime).at(-1) : undefined;
  const worked = calls.filter((span) => span !== words);
  // Times are whole milliseconds, so a step that starts within one of a failure's end came after it.
  const wentOn = (span: T) => worked.some((other) => startOf(other) >= endOf(span) - 1 && byTime(other, span) > 0);
  const last = failed.filter((span) => !wentOn(span)).sort((a, b) => startOf(a) - startOf(b)).at(-1);
  return last && failed.filter((span) => span === last || endOf(span) > startOf(last)).sort((a, b) => endOf(a) - endOf(b))[0];
}

/**
 * The step whose error ended the run. An agent can catch one error and die on another, so the error on the failed
 * root decides: the step that raised it, the step whose error the agent wrapped in its own, the step that used up the
 * run's time limit, or the root itself when the agent's own code did. Without a failed root (not sent, or not stored
 * yet), or when the root does not say why it failed, it is the first failure that no retry got past, and `endedRun` is false.
 * Times must share one format, because they are compared as text.
 */
export function endingFailure<T extends StepLike>(spans: T[]): { step: T; endedRun: boolean } | undefined {
  const ids = new Set(spans.map((span) => span.spanId));
  const isRoot = (span: T) => !span.parentSpanId || !ids.has(span.parentSpanId);
  const recovered = recoveredFailures(spans);
  // In a run sent without parents every step looks like a root, so one that a retry got past did not end the run.
  const roots = spans.filter((span) => isRoot(span) && failedOrTimedOut(span) && !recovered.has(span.spanId)).sort(byTime);
  const latest = roots.at(-1);
  // Empty OpenTelemetry steps are not stored, so the steps inside them have a parent nobody knows. A real root that recorded its cause goes first.
  const root = latest?.parentSpanId ? roots.findLast((span) => !span.parentSpanId && causeOf(span)) ?? latest : latest;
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
  const raisedBy = raised.filter((span) => !parents.has(span.spanId)).sort((a, b) => shared(a) - shared(b) || byTime(a, b)).at(-1);
  // A step can wrap the error of a step inside it as well.
  return { step: recordedCause(spans, raisedBy ?? root) ?? raisedBy ?? usedUpTime(spans, root) ?? wrappedFailure(spans, root, recovered) ?? root, endedRun };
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
