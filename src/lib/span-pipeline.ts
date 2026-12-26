import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { getStrings, setStrings } from "@/lib/redis-cache";
import { ingestSpan } from "@/lib/tinybird";

/** The normalized span event produced by /api/ingest (and the `uncoil/span.received` Inngest event). */
export type SpanEvent = {
  spanId: string; runId: string; projectId: string; projectDocId: string; spanType: string;
  input: string; output: string; attachments?: string; latencyMs: number; costUsd: number;
  modelId: string; toolName: string; metadata: unknown; parentSpanId: string; sessionId: string;
  endUserId: string; environment: string; release: string; tags: string[]; traceName: string;
  inputTokens: number; outputTokens: number; ttftMs: number; retryCount: number; errorType: string;
  errorMessage: string; isStreamChunk: boolean; streamSequence: number; streamFinal: boolean;
  payloadFormat: string; stackTrace: string; timedOut: boolean; timeoutMs: number; createdAt: string;
  /** A failed model call after which the SDK always sends another step. */
  nextTryExpected?: boolean;
  /** Set once the span is stored, so a background consumer never stores it twice. */
  persisted?: boolean;
};

/**
 * Stores one span: the Tinybird row plus the Convex run and session summaries.
 * Ingestion runs this before it acknowledges a span, so storage never depends on a background queue.
 */
export async function storeSpanRow(span: SpanEvent) {
  await ingestSpan({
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
  });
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

/** The rule of UNKNOWN_COST in trace-list-sql.ts: a step without a model that only repeats the tokens of its model calls is not unknown. */
function costIsUnknown(span: SpanEvent) {
  const repeatsTokens = !span.modelId && span.spanType !== "llm_call" && (span.inputTokens ?? 0) + (span.outputTokens ?? 0) > 0;
  return !span.costUsd && !repeatsTokens && (span.metadata as { costSource?: unknown } | null | undefined)?.costSource === "none";
}

export async function recordRunSummary(span: SpanEvent) {
  return retryOnConflict(() => getConvexClient().mutation(api.agentRuns.upsertRunFromSpan, {
    serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
    runId: span.runId, projectId: span.projectDocId as Id<"projects">, costUsd: span.costUsd, spanType: span.spanType, createdAt: span.createdAt,
    modelId: span.modelId || undefined, sessionId: span.sessionId || undefined,
    environment: span.environment || undefined, release: span.release || undefined,
    spanId: span.spanId || undefined, latencyMs: span.latencyMs || undefined, guardStop: guardStopOf(span),
    testTrace: span.tags?.includes(TEST_TRACE_TAG) || undefined,
    stepFailed: Boolean(span.errorType) || Boolean(span.timedOut) || undefined,
    closesRun: (span.spanType === "error" && !span.parentSpanId) || undefined,
    costUnknown: costIsUnknown(span) || undefined,
    nextTryExpected: span.nextTryExpected || undefined,
  }));
}

/** Adds the span to its Convex session summary; a no-op for spans without a session. */
export async function recordSessionSummary(span: SpanEvent, isNewTrace: boolean) {
  if (span.sessionId) {
    const status = span.spanType === "error" ? "failed" : span.spanType === "run_end" ? "completed" : "running";
    await retryOnConflict(() => getConvexClient().mutation(api.sessions.upsertFromSpan, {
      serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
      projectId: span.projectDocId as Id<"projects">, sessionId: span.sessionId, endUserId: span.endUserId || undefined,
      environment: span.environment || undefined, release: span.release || undefined,
      traceName: span.traceName || undefined, tags: span.tags ?? [], createdAt: span.createdAt,
      costUsd: span.costUsd, status, isNewTrace, spanId: span.spanId || undefined,
    }));
  }
}

/** How long a half-stored span is remembered: as long as the ingest routes remember a stored one. */
const SPAN_PROGRESS_TTL_SECONDS = 24 * 60 * 60;

/**
 * Stores a span and adds it to its run and session. The row goes to an append-only table and the run adds up costs, so when a later
 * write fails, the finished ones are remembered and the sender's retry does only the rest.
 */
export async function persistSpan(span: SpanEvent) {
  const progressKey = `span-progress:${span.projectDocId}:${span.spanId}:${span.streamSequence ?? 0}:${span.createdAt}`;
  // "row": the row is saved. "run" and "new-run": the run summary too, and whether this span opened the run.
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
