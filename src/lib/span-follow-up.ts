import type { SpanEvent } from "./span-pipeline.ts";

/** Longest error text carried in a background job event; the full text stays in span storage. */
export const FOLLOW_UP_ERROR_CHARS = 2000;

/**
 * Event data for the background job of a span that is already stored.
 * The queue keeps every event in its own history, so this carries ids and the few fields the job
 * needs, never the span's input, output, attachments, metadata or stack trace. The job reads the
 * span text back from storage when an evaluator needs it.
 */
export function followUpEventData(span: SpanEvent) {
  return {
    spanId: span.spanId,
    runId: span.runId,
    projectId: span.projectId,
    projectDocId: span.projectDocId,
    spanType: span.spanType,
    modelId: span.modelId,
    toolName: span.toolName,
    environment: span.environment,
    tags: span.tags,
    errorType: span.errorType.slice(0, 200),
    errorMessage: span.errorMessage.slice(0, FOLLOW_UP_ERROR_CHARS),
    streamSequence: span.streamSequence,
    createdAt: span.createdAt,
    persisted: true as const,
  };
}
