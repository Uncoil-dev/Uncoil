import { endingFailure } from "./ending-failure";
import { failedStepIds } from "./failed-steps";
import { failureFingerprint } from "@/lib/failure-fingerprint";
import { redactString } from "@/lib/redaction";
import type { SpanRow } from "@/lib/tinybird";
import { isFailed } from "./trace-diff";

type FailureSpan = Pick<SpanRow, "spanId" | "parentSpanId" | "spanType" | "toolName" | "modelId" | "errorType" | "errorMessage" | "createdAt"> & Partial<Pick<SpanRow, "input" | "timedOut" | "latencyMs">>;

const MESSAGE_LIMIT = 500;

function stepName(span: FailureSpan) {
  return span.toolName || span.modelId || span.spanType;
}

/**
 * Names the step whose error ended a run (spans in start order), the steps above it, and its position. An error the
 * run got past, such as a busy server before a retry, is named only when nothing else failed.
 * Returns null when no span failed. Only a trimmed, redacted error message is included, never payload bodies.
 */
export function summarizeFailure(spans: FailureSpan[], redactionRules?: string[]) {
  const ending = endingFailure(spans)?.step;
  const failures = ending && isFailed(ending) ? new Set([ending.spanId]) : failedStepIds(spans);
  const index = spans.findIndex((span) => failures.has(span.spanId));
  if (index === -1) return null;
  const failed = spans[index];
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const parentChain: string[] = [];
  const seen = new Set([failed.spanId]);
  for (let parent = byId.get(failed.parentSpanId); parent && !seen.has(parent.spanId); parent = byId.get(parent.parentSpanId)) {
    seen.add(parent.spanId);
    parentChain.unshift(stepName(parent));
  }
  const message = failed.errorMessage ? redactString(String(failed.errorMessage), redactionRules?.length ? redactionRules : undefined).slice(0, MESSAGE_LIMIT) : null;
  return {
    stepId: failed.spanId,
    stepName: stepName(failed),
    stepType: failed.spanType,
    stepIndex: index,
    errorType: failed.errorType || null,
    errorMessage: message,
    parentChain,
  };
}

/** Fingerprint of a run's failure, as stored with fix notes. Both saving and looking up a note go through here so they agree. */
export function fingerprintOfFailure(failure: NonNullable<ReturnType<typeof summarizeFailure>>) {
  return failureFingerprint({ message: failure.errorMessage ?? "", type: failure.errorType, tool: failure.stepName });
}
