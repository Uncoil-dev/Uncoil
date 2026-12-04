import type { SpanRow } from "@/lib/tinybird";

/** Fills optional analytics columns with defaults so clients always see a full span shape. */
export function normalizeSpan(span: SpanRow) {
  return {
    ...span,
    attachments: span.attachments ?? "[]",
    inputTokens: span.inputTokens ?? 0,
    outputTokens: span.outputTokens ?? 0,
    ttftMs: span.ttftMs ?? 0,
    retryCount: span.retryCount ?? 0,
    errorType: span.errorType ?? "",
    errorMessage: span.errorMessage ?? "",
    isStreamChunk: span.isStreamChunk ?? false,
    streamSequence: span.streamSequence ?? 0,
    streamFinal: span.streamFinal ?? true,
    payloadFormat: span.payloadFormat ?? "json",
    stackTrace: span.stackTrace ?? "",
    timedOut: span.timedOut ?? false,
    timeoutMs: span.timeoutMs ?? 0,
  };
}
