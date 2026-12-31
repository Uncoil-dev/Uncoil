import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { getStrings, setStrings } from "@/lib/redis-cache";
import { isUnfinishedNote } from "@/lib/ingest-payload";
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
  /** A failed model call after which the SDK always sends another step. */
  nextTryExpected?: boolean;
  /** Set once the span is stored, so a background consumer never stores it twice. */
  persisted?: boolean;
};

/** Fits a number a sender gave into a whole-number column; ClickHouse refuses the whole insert otherwise. */
const wholeNumber = (value: number | undefined, max = 2 ** 32 - 1) => Math.min(max, Math.max(0, Math.round(value ?? 0) || 0));

function rowOf(span: SpanEvent): Parameters<typeof ingestSpan>[0] {
  return {
    spanId: span.spanId, runId: span.runId, projectId: span.projectId, spanType: span.spanType,
    input: span.input, output: span.output, attachments: span.attachments ?? "[]", latencyMs: wholeNumber(span.latencyMs, 2 ** 31 - 1),
    costUsd: span.costUsd, modelId: span.modelId, toolName: span.toolName, parentSpanId: span.parentSpanId,
    metadata: span.metadata as Record<string, unknown>, sessionId: span.sessionId ?? "", endUserId: span.endUserId ?? "",
    environment: span.environment ?? "", release: span.release ?? "", tags: span.tags ?? [], traceName: span.traceName ?? "",
    inputTokens: wholeNumber(span.inputTokens), outputTokens: wholeNumber(span.outputTokens), ttftMs: wholeNumber(span.ttftMs),
    retryCount: wholeNumber(span.retryCount, 2 ** 16 - 1), errorType: span.errorType ?? "", errorMessage: span.errorMessage ?? "",
    isStreamChunk: span.isStreamChunk ?? false, streamSequence: wholeNumber(span.streamSequence), streamFinal: span.streamFinal ?? true,
    payloadFormat: span.payloadFormat ?? "json", stackTrace: span.stackTrace ?? "", timedOut: span.timedOut ?? false,
    timeoutMs: wholeNumber(span.timeoutMs), createdAt: span.createdAt,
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

/** The rule of UNKNOWN_COST in trace-list-sql.ts: a step without a model that only repeats the tokens of its model calls is not unknown. */
function costIsUnknown(span: SpanEvent) {
  const repeatsTokens = !span.modelId && span.spanType !== "llm_call" && (span.inputTokens ?? 0) + (span.outputTokens ?? 0) > 0;
  return !span.costUsd && !repeatsTokens && (span.metadata as { costSource?: unknown } | null | undefined)?.costSource === "none";
}

/** What a span adds to its run. */
function runStepOf(span: SpanEvent) {
  return {
    runId: span.runId, projectId: span.projectDocId as Id<"projects">, costUsd: span.costUsd, spanType: span.spanType, createdAt: span.createdAt,
    modelId: span.modelId || undefined, sessionId: span.sessionId || undefined,
    environment: span.environment || undefined, release: span.release || undefined,
    spanId: span.spanId || undefined, latencyMs: wholeNumber(span.latencyMs, 2 ** 31 - 1) || undefined, guardStop: guardStopOf(span),
    testTrace: span.tags?.includes(TEST_TRACE_TAG) || undefined, nextTryExpected: span.nextTryExpected || undefined,
    stepFailed: Boolean(span.errorType) || Boolean(span.timedOut) || undefined,
    closesRun: (span.spanType === "error" && !span.parentSpanId) || undefined,
    costUnknown: costIsUnknown(span) || undefined,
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
/** Longer than an exporter keeps trying after its request was cut off. */
const CUT_OFF_TTL_SECONDS = 10 * 60;
/** "row": the row is saved. "run" and "new-run": the run summary too, and whether this span opened the run. */
type Progress = "row" | "run" | "new-run";
export const progressKeyOf = (span: SpanEvent) => `span-progress:${span.projectDocId}:${span.spanId}:${span.streamSequence ?? 0}:${span.createdAt}`;

/** Takes over adding spans with a stored row to their runs and sessions. False when it can't, so they are added right away. */
type Hold = (spans: SpanEvent[]) => Promise<boolean>;

/**
 * Stores a span and adds it to its run and session. The row goes to an append-only table and the run adds up costs, so when a later
 * write fails, the finished ones are remembered and the sender's retry does only the rest.
 */
export async function persistSpan(span: SpanEvent, hold?: Hold) {
  const progressKey = progressKeyOf(span);
  let [done] = await getStrings([progressKey]);
  if (!done) await storeSpanRow(span);
  if (!done && await hold?.([span])) return { created: false };
  done ??= "row";
  try {
    if (done === "row") {
      const run = await recordRunSummary(span);
      done = run.created ? "new-run" : "run";
      if (run.created || !isUnfinishedNote(span)) await recordSessionSummary(span, run.created);
      return run;
    }
    if (done === "new-run" || !isUnfinishedNote(span)) await recordSessionSummary(span, done === "new-run");
    return { created: done === "new-run" };
  } catch (error) {
    await setStrings([[progressKey, done]], SPAN_PROGRESS_TTL_SECONDS);
    throw error;
  }
}

/** Most spans one `persistSpans` call may take. Below the 100 span ids a run remembers, so a repeated write is still recognized. */
export const MAX_SPANS_PER_WRITE = 50;

/** Saves the rows with one insert, or one by one when ClickHouse cannot read a value in them. Returns the spans it refused, with the error. */
async function storeRows(spans: SpanEvent[]) {
  const refused = new Map<SpanEvent, unknown>();
  try {
    await ingestSpanRows(spans.map(rowOf));
  } catch (error) {
    if ((error as Error).cause !== 400) throw error;
    await Promise.all(spans.map((span) => ingestSpanRows([rowOf(span)]).catch((reason) => refused.set(span, reason))));
  }
  return refused;
}

/**
 * Stores spans of one project together: one insert for the rows, one mutation for their runs and one for their sessions, each all or
 * nothing. The totals come out the same as with `persistSpan` on each span in order, and a retry continues where a failure left off.
 * `onRowStored` runs for each span whose row is saved, also when a summary write after it fails.
 * When storage refuses the rows because of a value in one of them, the others are still saved. Returns the refused ones.
 * With `rowsSaved` the rows were stored earlier and only the runs and sessions are left.
 */
export async function persistSpans(spans: SpanEvent[], { onRowStored, hold, rowsSaved }: { onRowStored?: (span: SpanEvent) => void; hold?: Hold; rowsSaved?: boolean } = {}) {
  const remembered = await getStrings(spans.map(progressKeyOf));
  const progress = new Map<SpanEvent, Progress>();
  spans.forEach((span, index) => { if (remembered[index]) progress.set(span, remembered[index] as Progress); else if (rowsSaved) progress.set(span, "row"); });
  const newRows = spans.filter((span) => !progress.has(span));
  const refused = await storeRows(newRows);
  for (const span of newRows) if (!refused.has(span)) progress.set(span, "row");
  const justSaved = newRows.filter((span) => progress.has(span));
  const handedOver = hold && await hold(justSaved) ? new Set(justSaved) : undefined;
  const saved = spans.filter((span) => progress.has(span) && !handedOver?.has(span));
  // Written down after each write, so a server that stops halfway does not leave steps that the retry saves or counts again.
  const remember = (done: SpanEvent[], ttlSeconds: number) => setStrings(done.map((span) => [progressKeyOf(span), progress.get(span)!]), ttlSeconds);
  if (!handedOver) await remember(justSaved, CUT_OFF_TTL_SECONDS);
  spans.forEach((span) => { if (progress.has(span)) onRowStored?.(span); });
  const serverSecret = process.env.EVALUATION_INTERNAL_SECRET ?? "";
  try {
    const uncounted = saved.filter((span) => progress.get(span) === "row");
    if (uncounted.length > 0) {
      const created = await retryOnConflict(() => getConvexClient().mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret, steps: uncounted.map(runStepOf) }), BATCH_WRITE_ATTEMPTS);
      uncounted.forEach((span, index) => progress.set(span, created[index] ? "new-run" : "run"));
      await remember(uncounted, CUT_OFF_TTL_SECONDS);
    }
    // A note about an open step only counts for the session when it opened the run, as in `persistSpan`.
    const inSession = saved.filter((span) => span.sessionId && (progress.get(span) === "new-run" || !isUnfinishedNote(span)));
    if (inSession.length > 0) {
      await retryOnConflict(() => getConvexClient().mutation(api.sessions.upsertFromSpans, { serverSecret, steps: inSession.map((span) => sessionStepOf(span, progress.get(span) === "new-run")) }), BATCH_WRITE_ATTEMPTS);
    }
  } catch (error) {
    await remember(saved, SPAN_PROGRESS_TTL_SECONDS);
    throw error;
  }
  return refused;
}
