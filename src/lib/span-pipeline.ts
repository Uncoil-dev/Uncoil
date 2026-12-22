import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { getStrings, setStrings } from "@/lib/redis-cache";
import { ingestSpan, ingestSpanRows } from "@/lib/tinybird";

/** The normalized span event produced by /api/ingest (and the `uncoil/span.received` Inngest event). */
export type SpanEvent = {
  spanId: string; runId: string; projectId: string; projectDocId: string; spanType: string;
  input: string; output: string; attachments?: string; latencyMs: number; costUsd: number;
  modelId: string; toolName: string; metadata: unknown; parentSpanId: string; sessionId: string;
  endUserId: string; environment: string; release: string; tags: string[]; traceName: string;
  inputTokens: number; outputTokens: number; ttftMs: number; retryCount: number; errorType: string;
  errorMessage: string; isStreamChunk: boolean; streamSequence: number; streamFinal: boolean;
  payloadFormat: string; stackTrace: string; timedOut: boolean; timeoutMs: number; createdAt: string;
  /** Set once the span is stored, so a background consumer never stores it twice. */
  persisted?: boolean;
};

function rowOf(span: SpanEvent): Parameters<typeof ingestSpan>[0] {
  return {
    spanId: span.spanId, runId: span.runId, projectId: span.projectId, spanType: span.spanType,
    input: span.input, output: span.output, attachments: span.attachments ?? "[]", latencyMs: span.latencyMs,
    costUsd: span.costUsd, modelId: span.modelId, toolName: span.toolName, parentSpanId: span.parentSpanId,
    metadata: span.metadata as Record<string, unknown>, sessionId: span.sessionId ?? "", endUserId: span.endUserId ?? "",
    environment: span.environment ?? "", release: span.release ?? "", tags: span.tags ?? [], traceName: span.traceName ?? "",
    inputTokens: span.inputTokens ?? 0, outputTokens: span.outputTokens ?? 0, ttftMs: span.ttftMs ?? 0,
    retryCount: span.retryCount ?? 0, errorType: span.errorType ?? "", errorMessage: span.errorMessage ?? "",
    isStreamChunk: span.isStreamChunk ?? false, streamSequence: span.streamSequence ?? 0, streamFinal: span.streamFinal ?? true,
    payloadFormat: span.payloadFormat ?? "json", stackTrace: span.stackTrace ?? "", timedOut: span.timedOut ?? false,
    timeoutMs: span.timeoutMs ?? 0, createdAt: span.createdAt,
  };
}

/**
 * Stores one span: the Tinybird row plus the Convex run and session summaries.
 * Ingestion runs this before it acknowledges a span, so storage never depends on a background queue.
 */
export async function storeSpanRow(span: SpanEvent) {
  await ingestSpan(rowOf(span));
}

/** Tag the SDK `test-trace` command puts on its sample run. */
export const TEST_TRACE_TAG = "uncoil-test-trace";

/** Adds the span to its Convex run summary. Each call adds the span's cost again, so run it once per span. */
const GUARD_PRIMITIVES = new Set(["cost_cap", "loop_stop", "kill_switch"]);

/** The Spend Guard primitive named by a `guard_stop` step, or undefined for any other span. */
export function guardStopOf(span: Pick<SpanEvent, "toolName" | "metadata">) {
  if (span.toolName !== "guard_stop") return undefined;
  const primitive = (span.metadata as { primitive?: unknown } | null | undefined)?.primitive;
  return typeof primitive === "string" && GUARD_PRIMITIVES.has(primitive) ? primitive : undefined;
}

/** A group of spans takes longer to write and costs more to lose than one span, so it waits out more collisions. */
const BATCH_WRITE_ATTEMPTS = 10;

/**
 * Spans of one run often arrive in parallel, so two writes to the same run or session row can collide.
 * Convex rejects the loser without saving anything, so trying it again is safe.
 */
async function retryOnConflict<T>(write: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write();
    } catch (error) {
      const conflict = String(error instanceof Error ? error.message : error).includes("OptimisticConcurrencyControlFailure");
      if (!conflict || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 25 * attempt + Math.random() * 50));
    }
  }
}

/** What a span adds to its run. */
function runStepOf(span: SpanEvent) {
  return {
    runId: span.runId, projectId: span.projectDocId as Id<"projects">, costUsd: span.costUsd, spanType: span.spanType, createdAt: span.createdAt,
    modelId: span.modelId || undefined, sessionId: span.sessionId || undefined,
    environment: span.environment || undefined, release: span.release || undefined,
    spanId: span.spanId || undefined, latencyMs: span.latencyMs || undefined, guardStop: guardStopOf(span),
    testTrace: span.tags?.includes(TEST_TRACE_TAG) || undefined,
  };
}

export async function recordRunSummary(span: SpanEvent) {
  return retryOnConflict(() => getConvexClient().mutation(api.agentRuns.upsertRunFromSpan, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", ...runStepOf(span) }));
}

/** What a span adds to its session. */
function sessionStepOf(span: SpanEvent, isNewTrace: boolean) {
  const status: "failed" | "completed" | "running" = span.spanType === "error" ? "failed" : span.spanType === "run_end" ? "completed" : "running";
  return {
    projectId: span.projectDocId as Id<"projects">, sessionId: span.sessionId, endUserId: span.endUserId || undefined,
    environment: span.environment || undefined, release: span.release || undefined,
    traceName: span.traceName || undefined, tags: span.tags ?? [], createdAt: span.createdAt,
    costUsd: span.costUsd, status, isNewTrace, spanId: span.spanId || undefined,
  };
}

/** Adds the span to its Convex session summary; a no-op for spans without a session. */
export async function recordSessionSummary(span: SpanEvent, isNewTrace: boolean) {
  if (span.sessionId) {
    await retryOnConflict(() => getConvexClient().mutation(api.sessions.upsertFromSpan, { serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "", ...sessionStepOf(span, isNewTrace) }));
  }
}

/** How long a half-stored span is remembered: as long as the ingest routes remember a stored one. */
const SPAN_PROGRESS_TTL_SECONDS = 24 * 60 * 60;
/** "row": the row is saved. "run" and "new-run": the run summary too, and whether this span opened the run. */
type Progress = "row" | "run" | "new-run";
const progressKeyOf = (span: SpanEvent) => `span-progress:${span.projectDocId}:${span.spanId}:${span.streamSequence ?? 0}:${span.createdAt}`;

/**
 * Stores a span and adds it to its run and session. The row goes to an append-only table and the run adds up costs, so when a later
 * write fails, the finished ones are remembered and the sender's retry does only the rest.
 */
export async function persistSpan(span: SpanEvent) {
  const progressKey = progressKeyOf(span);
  let [done] = await getStrings([progressKey]);
  if (!done) await storeSpanRow(span);
  done ??= "row";
  try {
    if (done === "row") {
      const run = await recordRunSummary(span);
      done = run.created ? "new-run" : "run";
      await recordSessionSummary(span, run.created);
      return run;
    }
    await recordSessionSummary(span, done === "new-run");
    return { created: done === "new-run" };
  } catch (error) {
    await setStrings([[progressKey, done]], SPAN_PROGRESS_TTL_SECONDS);
    throw error;
  }
}

/** Most spans one `persistSpans` call may take. Below the 100 span ids a run remembers, so a repeated write is still recognized. */
export const MAX_SPANS_PER_WRITE = 50;

/**
 * Stores spans of one project together: one insert for the rows, one mutation for their runs and one for their sessions, each all or
 * nothing. The totals come out the same as with `persistSpan` on each span in order, and a retry continues where a failure left off.
 * `onRowStored` runs for each span whose row is saved, also when a summary write after it fails.
 */
export async function persistSpans(spans: SpanEvent[], onRowStored?: (span: SpanEvent) => void) {
  const remembered = await getStrings(spans.map(progressKeyOf));
  const progress = new Map<SpanEvent, Progress>();
  spans.forEach((span, index) => { if (remembered[index]) progress.set(span, remembered[index] as Progress); });
  const newRows = spans.filter((span) => !progress.has(span));
  await ingestSpanRows(newRows.map(rowOf));
  for (const span of newRows) progress.set(span, "row");
  spans.forEach((span) => onRowStored?.(span));
  const serverSecret = process.env.EVALUATION_INTERNAL_SECRET ?? "";
  try {
    const uncounted = spans.filter((span) => progress.get(span) === "row");
    if (uncounted.length > 0) {
      const created = await retryOnConflict(() => getConvexClient().mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret, steps: uncounted.map(runStepOf) }), BATCH_WRITE_ATTEMPTS);
      uncounted.forEach((span, index) => progress.set(span, created[index] ? "new-run" : "run"));
    }
    const inSession = spans.filter((span) => span.sessionId);
    if (inSession.length > 0) {
      await retryOnConflict(() => getConvexClient().mutation(api.sessions.upsertFromSpans, { serverSecret, steps: inSession.map((span) => sessionStepOf(span, progress.get(span) === "new-run")) }), BATCH_WRITE_ATTEMPTS);
    }
  } catch (error) {
    await setStrings(spans.map((span) => [progressKeyOf(span), progress.get(span)!]), SPAN_PROGRESS_TTL_SECONDS);
    throw error;
  }
}
