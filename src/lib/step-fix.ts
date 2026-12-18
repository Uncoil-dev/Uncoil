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

/** A later successful call must identify the same recorded request. */
export function recoveredFailures(spans: StepLike[]): Set<string> {
  const failed = failedStepIds(spans, failedOrTimedOut);
  const recovered = new Set<string>();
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
    // A timed out call, or a write cut off by a reset, disconnect or ambiguous server error, may have run:
    // a later identical call proves nothing about it until the original outcome is checked.
    if (key && failed.has(span.spanId) && !isTimeout(span) && !needsReconciliation(span) && Number.isFinite(time) && (successes.get(key) ?? -Infinity) > time) {
      recovered.add(span.spanId);
    }
  }
  return recovered;
}

export function actionableFailures<T extends StepLike>(spans: T[]): Set<string> {
  const recovered = recoveredFailures(spans);
  return new Set([...failedStepIds(spans, failedOrTimedOut)].filter((id) => !recovered.has(id)));
}
