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
  /** Set on OpenTelemetry steps with a parent: their run ends with its root, so an error here does not end it. */
  insideRun?: boolean;
  /** The exact end in nanoseconds, to order OpenTelemetry steps that end in the same millisecond. */
  endedAtNano?: string;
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

/** What a span adds to its run. */
function runStepOf(span: SpanEvent) {
  return {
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
    costUnknown: (span.metadata as { costSource?: unknown } | null | undefined)?.costSource === "none" || undefined,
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
const progressKeyOf = (span: SpanEvent) => `span-progress:${span.projectDocId}:${span.spanId}:${span.streamSequence ?? 0}:${span.createdAt}`;

/**
 * Stores a span and adds it to its run and session. The row goes to an append-only table and the run adds up costs, so when a later
 * write fails, the finished ones are remembered and the sender's retry does only the rest.
 * `onRowStored` runs once the row is saved, also when a summary write after it fails. `rowStored` says the caller already saved it.
 */
export async function persistSpan(span: SpanEvent, onRowStored?: () => void, rowStored = false) {
  const progressKey = progressKeyOf(span);
  let [done] = await getStrings([progressKey]);
  if (!done && !rowStored) await storeSpanRow(span);
  onRowStored?.();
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
 */
export async function persistSpans(spans: SpanEvent[], onRowStored?: (span: SpanEvent) => void) {
  const remembered = await getStrings(spans.map(progressKeyOf));
  const progress = new Map<SpanEvent, Progress>();
  spans.forEach((span, index) => { if (remembered[index]) progress.set(span, remembered[index] as Progress); });
  const newRows = spans.filter((span) => !progress.has(span));
  const refused = await storeRows(newRows);
  for (const span of newRows) if (!refused.has(span)) progress.set(span, "row");
  const saved = spans.filter((span) => progress.has(span));
  // Written down after each write, so a server that stops halfway does not leave steps that the retry saves or counts again.
  const remember = (done: SpanEvent[], ttlSeconds: number) => setStrings(done.map((span) => [progressKeyOf(span), progress.get(span)!]), ttlSeconds);
  await remember(newRows.filter((span) => progress.has(span)), CUT_OFF_TTL_SECONDS);
  saved.forEach((span) => onRowStored?.(span));
  const serverSecret = process.env.EVALUATION_INTERNAL_SECRET ?? "";
  try {
    const uncounted = saved.filter((span) => progress.get(span) === "row");
    if (uncounted.length > 0) {
      const created = await retryOnConflict(() => getConvexClient().mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret, steps: uncounted.map(runStepOf) }), BATCH_WRITE_ATTEMPTS);
      uncounted.forEach((span, index) => progress.set(span, created[index] ? "new-run" : "run"));
      await remember(uncounted, CUT_OFF_TTL_SECONDS);
    }
    const inSession = saved.filter((span) => span.sessionId);
    if (inSession.length > 0) {
      await retryOnConflict(() => getConvexClient().mutation(api.sessions.upsertFromSpans, { serverSecret, steps: inSession.map((span) => sessionStepOf(span, progress.get(span) === "new-run")) }), BATCH_WRITE_ATTEMPTS);
    }
  } catch (error) {
    await remember(saved, SPAN_PROGRESS_TTL_SECONDS);
    throw error;
  }
  return refused;
}

/** Characters of text one shared write may carry, so a group of long prompts does not become one huge insert. */
const MAX_TEXT_PER_WRITE = 4 * 1024 * 1024;
/** Most that may wait per project. More is refused and sent again later, so neither memory nor the wait can grow without end. */
const MAX_WAITING_SPANS = 800;
const MAX_WAITING_TEXT = 40 * 1024 * 1024;
/** After this long a write no longer holds back the next one of its project, so one stuck request does not stop the rest. */
const WRITE_LANE_MS = 3_000;

type Waiting = { span: SpanEvent; text: number; saved: () => void; failed: (error: unknown) => void };
/** Spans waiting for the running write of their project. A project has an entry only while a write runs. */
const lanes = new Map<string, Waiting[]>();

const textOf = (span: SpanEvent) => span.input.length + span.output.length + (span.attachments?.length ?? 0) + span.stackTrace.length + span.errorMessage.length + JSON.stringify(span.metadata ?? {}).length;

function nextGroup(waiting: Waiting[]) {
  let count = 0;
  for (let text = 0; count < waiting.length && count < MAX_SPANS_PER_WRITE; count++) {
    text += waiting[count]!.text;
    if (count > 0 && text > MAX_TEXT_PER_WRITE) break;
  }
  return waiting.splice(0, count);
}

const saveAlone = ({ span, saved, failed }: Waiting, rowStored = false) => persistSpan(span, undefined, rowStored).then(() => saved(), failed);

async function saveGroup(group: Waiting[]) {
  if (group.length === 1) return saveAlone(group[0]!);
  let refused: Map<SpanEvent, unknown>;
  const stored = new Set<SpanEvent>();
  try {
    refused = await persistSpans(group.map(({ span }) => span), (span) => stored.add(span));
  } catch {
    // One span the database cannot take must not fail the others. One after another, because they add to the same counters.
    for (const each of group) await saveAlone(each, stored.has(each.span));
    return;
  }
  for (const { span, saved, failed } of group) {
    if (refused.has(span)) failed(refused.get(span));
    else saved();
  }
}

async function drainLane(projectId: string, waiting: Waiting[]) {
  while (waiting.length > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([saveGroup(nextGroup(waiting)), new Promise<void>((resolve) => { timer = setTimeout(resolve, WRITE_LANE_MS); })]);
    clearTimeout(timer);
  }
  lanes.delete(projectId);
}

/**
 * Stores one span that arrived in its own request, and settles once it is saved. Every span of a project adds to the same counters, so
 * parallel writes collide and some never get through. A span that arrives while another of its project is being written waits for that
 * write and then goes with the others that waited. A span that arrives alone is written at once.
 */
export function persistArrivingSpan(span: SpanEvent) {
  return new Promise<void>((saved, failed) => {
    const entry = { span, text: textOf(span), saved, failed };
    const waiting = lanes.get(span.projectDocId);
    if (waiting) {
      if (waiting.length >= MAX_WAITING_SPANS || waiting.reduce((text, each) => text + each.text, entry.text) > MAX_WAITING_TEXT) {
        failed(new Error("Too many spans of this project are waiting to be saved"));
        return;
      }
      waiting.push(entry);
      return;
    }
    const lane = [entry];
    lanes.set(span.projectDocId, lane);
    void drainLane(span.projectDocId, lane);
  });
}
