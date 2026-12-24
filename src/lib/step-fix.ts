import { needsReconciliation } from "./delivery-uncertainty.ts";
import { failedStepIds } from "./failed-steps.ts";
import { isMaskedText } from "./masked-text.ts";
import { isFailed } from "./trace-diff.ts";

type StepLike = {
  spanId: string; spanType: string; toolName?: string; createdAt: string;
  errorType?: string; errorMessage?: string; parentSpanId?: string; input?: string | null; timedOut?: boolean;
};

const TIMEOUT = /timed?[\s_-]?out|deadline[\s_-]?exceeded/i;

export function isTimeout(span: Pick<StepLike, "errorType" | "errorMessage" | "timedOut">): boolean {
  return !!span.timedOut || TIMEOUT.test(span.errorType ?? "") || TIMEOUT.test(span.errorMessage ?? "");
}

export const failedOrTimedOut = (span: Pick<StepLike, "spanType" | "errorType" | "errorMessage" | "timedOut">) => isFailed(span) || isTimeout(span);

function requestKey(span: StepLike): string | null {
  const input = span.input;
  if (!span.toolName?.trim() || !input?.trim() || isMaskedText(input)) return null;
  if (/^(?:\{\s*\}|\[\s*\]|null|undefined|\[content not recorded\])$/i.test(input.trim()) || input.length > 65536) return null;
  return JSON.stringify([span.parentSpanId || "", span.spanType, span.toolName, input]);
}

/**
 * A later successful call must identify the same recorded request. A failure whose delivery is uncertain (timeout,
 * reset, disconnect, ambiguous server error) is never listed here, because a later success does not show what
 * happened to the first attempt. Those are listed by laterSuccessAfterUncertain instead.
 */
export function recoveredFailures(spans: StepLike[]): Set<string> {
  return classifyRetries(spans).recovered;
}

/** Failed steps with uncertain delivery that a later identical call followed. They stay unresolved; this only reports the later success. */
export function laterSuccessAfterUncertain(spans: StepLike[]): Set<string> {
  return classifyRetries(spans).unverified;
}

function classifyRetries(spans: StepLike[]): { recovered: Set<string>; unverified: Set<string> } {
  const failed = failedStepIds(spans, failedOrTimedOut);
  const recovered = new Set<string>();
  const unverified = new Set<string>();
  const successes = new Map<string, number>();
  const parentOf = new Map<string, string>();
  for (const span of spans) if (span.parentSpanId) parentOf.set(span.spanId, span.parentSpanId);
  // Every ancestor of a failed or timed out span is tainted. Each id is added once, so this is linear.
  const tainted = new Set<string>();
  for (const span of spans) {
    if (!failedOrTimedOut(span)) continue;
    let up = span.parentSpanId;
    while (up && !tainted.has(up)) {
      tainted.add(up);
      up = parentOf.get(up);
    }
  }
  const entries = spans.map((span) => ({ span, key: requestKey(span), time: Date.parse(span.createdAt) }));
  for (const { span, key, time } of entries) {
    if (!key || !Number.isFinite(time) || failedOrTimedOut(span) || tainted.has(span.spanId)) continue;
    successes.set(key, Math.max(successes.get(key) ?? -Infinity, time));
  }
  for (const { span, key, time } of entries) {
    if (!key || !failed.has(span.spanId) || !Number.isFinite(time) || (successes.get(key) ?? -Infinity) <= time) continue;
    // A timed out call, or any call cut off by a reset, disconnect or ambiguous server error, may have run:
    // a later identical call proves nothing about it until the original outcome is checked.
    if (isTimeout(span) || needsReconciliation(span)) unverified.add(span.spanId);
    else recovered.add(span.spanId);
  }
  return { recovered, unverified };
}

export function actionableFailures<T extends StepLike>(spans: T[]): Set<string> {
  const recovered = recoveredFailures(spans);
  return new Set([...failedStepIds(spans, failedOrTimedOut)].filter((id) => !recovered.has(id)));
}

/**
 * True when the run's closing step that ends last is run_end, not error: the run got past its failed steps.
 * The same rule as ENDED_WITH_RUN_END, so an opened run and the trace list agree.
 */
export function runEndedWell(spans: Array<{ spanType: string; createdAt: string; latencyMs?: number }>): boolean {
  let last: { spanType: string; end: number } | undefined;
  for (const { spanType, createdAt, latencyMs } of spans) {
    if (spanType !== "run_end" && spanType !== "error") continue;
    const end = Date.parse(createdAt) + (Number(latencyMs) || 0);
    if (!last || end > last.end) last = { spanType, end };
  }
  return last?.spanType === "run_end";
}
