import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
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
  /** Set once the span is stored, so a background consumer never stores it twice. */
  persisted?: boolean;
  /** Set on OpenTelemetry steps with a parent: their run ends with its root, so an error here does not end it. */
  insideRun?: boolean;
  /** The exact end in nanoseconds, to order OpenTelemetry steps that end in the same millisecond. */
  endedAtNano?: string;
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

export async function recordRunSummary(span: SpanEvent) {
  return retryOnConflict(() => getConvexClient().mutation(api.agentRuns.upsertRunFromSpan, {
    serverSecret: process.env.EVALUATION_INTERNAL_SECRET ?? "",
    runId: span.runId, projectId: span.projectDocId as Id<"projects">, costUsd: span.costUsd, spanType: span.spanType, createdAt: span.createdAt,
    modelId: span.modelId || undefined, sessionId: span.sessionId || undefined,
    environment: span.environment || undefined, release: span.release || undefined,
    spanId: span.spanId || undefined, latencyMs: span.latencyMs || undefined, guardStop: guardStopOf(span),
    testTrace: span.tags?.includes(TEST_TRACE_TAG) || undefined,
    stepFailed: Boolean(span.errorType) || Boolean(span.timedOut) || undefined,
    endedAtNano: span.endedAtNano,
    closesRun: span.spanType !== "error" ? undefined : !span.parentSpanId || (span.insideRun ? false : undefined),
    // Also set for a failed try of orchestrate() that did not end its run: the SDKs never send one alone from a run they
    // sampled out, so it proves the run is kept as well as a good step does.
    stepWentWell: (span.spanType === "llm_call" && (span.metadata as Record<string, unknown> | null | undefined)?.orchestrationError === true) || !(span.spanType === "error" || span.errorType || span.errorMessage || span.timedOut) || undefined,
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

export async function persistSpan(span: SpanEvent) {
  await storeSpanRow(span);
  const run = await recordRunSummary(span);
  await recordSessionSummary(span, run.created);
  return run;
}
