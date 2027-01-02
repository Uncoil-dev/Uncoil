/**
 * Names the step an agent is stuck in.
 *
 * A step is sent when it ends, so an agent that hangs and is then killed would leave no sign of the step it hung in. When
 * the innermost open step has been quiet for `NOTE_AFTER_MS`, a small note about it is sent: its name, its kind and when it
 * started, never its input. The note's id is the step's id plus `NOTE_SUFFIX`, so Uncoil drops it once the step itself arrives.
 */
import { clock, msSince } from "./clock";
import type { SpanData } from "./index";

export const NOTE_AFTER_MS = 30_000;
const NOTE_TYPE = "unfinished";
const NOTE_SUFFIX = ":unfinished";

/** What a note takes over from its step. The rest is content, or only known at the end. */
type Named = Pick<SpanData, "runId" | "parentSpanId" | "spanType" | "toolName" | "traceName" | "sessionId" | "endUserId" | "environment" | "release" | "tags">;
interface OpenStep { inside: number; timer?: ReturnType<typeof setTimeout>; note?: () => void }

/** Steps that may still get a note, by id. A step leaves once it is noted, so one that never ends is not kept. */
const open = new Map<string, OpenStep>();

let keepContext: () => (fn: () => unknown) => unknown = () => (fn) => fn();
/** Set by the tracer: gives a function that runs others in the trace context of this moment, because a timer can fire in another one. */
export function setKeepContext(keep: typeof keepContext) { keepContext = keep; }

/** Watch a step until the returned function is called. `read` gives its data, again when a note is due. */
export function stepOpened(spanId: string, started: number, read: () => Named, client: { ingest(note: SpanData): Promise<void> }): () => void {
  const parent = read().parentSpanId;
  const around = parent ? open.get(parent) : undefined;
  const inContext = keepContext();
  const step: OpenStep = { inside: 0 };
  const begun = clock();
  step.note = () => {
    step.note = undefined;
    if (open.get(spanId) === step) open.delete(spanId);
    try { inContext(() => void client.ingest(noteFor(spanId, started, msSince(begun), read())).catch(() => {})); } catch { /* Tracing never breaks the app. */ }
  };
  open.set(spanId, step);
  if (around) {
    around.inside++;
    clearTimeout(around.timer);
  }
  wait(step);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    step.note = undefined;
    clearTimeout(step.timer);
    if (open.get(spanId) === step) open.delete(spanId);
    if (around && --around.inside === 0) wait(around);
  };
}

/** Sends the notes that are still due, because the process ends now and these steps never will. Steps with one inside are not named. */
export function noteOpenSteps() {
  for (const step of [...open.values()]) {
    clearTimeout(step.timer);
    if (step.inside === 0) step.note?.();
  }
}

function wait(step: OpenStep) {
  if (!step.note) return;
  try {
    step.timer = setTimeout(() => step.note?.(), NOTE_AFTER_MS);
    (step.timer as { unref?: () => void }).unref?.(); // never keeps a finished script running
  } catch { /* Some runtimes refuse timers outside a request. */ }
}

function noteFor(spanId: string, started: number, openFor: number, step: Named): SpanData {
  const { runId, traceName, sessionId, endUserId, environment, release, tags } = step;
  return {
    runId, traceName, sessionId, endUserId, environment, release, tags,
    spanId: spanId + NOTE_SUFFIX,
    // A step without a parent would read as the end of the run, so the note of an outermost step hangs from that step.
    parentSpanId: step.parentSpanId ?? spanId,
    spanType: NOTE_TYPE,
    toolName: `${step.toolName} (not finished)`,
    output: `This step started and had not finished after ${Math.floor(openFor / 1000)} seconds. Uncoil has not received its end.`,
    latencyMs: openFor,
    costUsd: 0,
    metadata: { stepType: step.spanType },
    createdAt: new Date(started).toISOString(),
  };
}
