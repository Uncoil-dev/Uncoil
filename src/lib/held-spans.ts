import { reportHandledError } from "@/lib/crash-report";
import { heldProjects, pushHeld, readHeld, removeHeld } from "@/lib/redis-cache";
import { MAX_SPANS_PER_WRITE, persistSpans, type SpanEvent } from "@/lib/span-pipeline";

/**
 * How long a stored span may wait before it is added to its run and session. Each write rewrites the whole run, so the steps
 * an agent takes within a few seconds are added together. A step that ends a run is added at once, with all that wait before it.
 */
export const HOLD_MS = 3_000;
/** A project whose spans waited this long lost the server that held them, or its last write failed. The sweep adds them. */
const LEFT_BEHIND_MS = 30_000;
/** One write that hangs must not keep the project's next ones waiting. */
const MAX_WRITE_MS = 10_000;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const writing = new Map<string, Promise<void>>();
/** The write of each project that has not started yet. It will take every span held until it starts. */
const next = new Map<string, Promise<void>>();

const endsRun = (span: SpanEvent) => span.spanType === "run_end" || span.spanType === "error";

/** What the run and session need to know about a span. Its text is stored already and stays out of Redis. */
function summaryOf(span: SpanEvent): SpanEvent {
  const { primitive, costSource } = (span.metadata ?? {}) as { primitive?: unknown; costSource?: unknown };
  return { ...span, input: "", output: "", attachments: undefined, errorMessage: "", stackTrace: "", metadata: { primitive, costSource } };
}

/** Keeps stored spans of one project in Redis until they are added to their runs. False when Redis can't keep them, so the caller adds them now. */
export async function holdSpans(spans: SpanEvent[]) {
  if (spans.length === 0) return true;
  const projectId = spans[0].projectDocId;
  let held: number;
  try {
    held = await pushHeld(projectId, spans.map((span) => JSON.stringify(summaryOf(span))));
  } catch {
    return false;
  }
  if (held === 0) return false;
  if (held >= MAX_SPANS_PER_WRITE || spans.some(endsRun)) void addHeld(projectId);
  else if (!timers.has(projectId)) timers.set(projectId, setTimeout(() => void addHeld(projectId), HOLD_MS));
  return true;
}

/** Waits until a span that ends its run is counted, so whoever is told about the end finds the run ended. */
export async function whenCounted(span: SpanEvent) {
  if (endsRun(span)) await (next.get(span.projectDocId) ?? writing.get(span.projectDocId));
}

/** Adds the project's held spans to their runs and sessions, one write at a time. Never rejects: what fails stays held for the sweep. */
export function addHeld(projectId: string): Promise<void> {
  clearTimeout(timers.get(projectId));
  timers.delete(projectId);
  const waiting = next.get(projectId);
  if (waiting) return waiting;
  const write = (writing.get(projectId) ?? Promise.resolve()).then(async () => {
    next.delete(projectId);
    writing.set(projectId, write);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<void>((_, reject) => { timer = setTimeout(() => reject(new Error("Adding held spans to their runs took too long")), MAX_WRITE_MS); });
    try {
      await Promise.race([addAll(projectId), tooLong]);
    } catch (error) {
      await reportHandledError("adding held spans to their runs", error);
    } finally {
      clearTimeout(timer);
      if (writing.get(projectId) === write) writing.delete(projectId);
    }
  });
  next.set(projectId, write);
  return write;
}

async function addAll(projectId: string) {
  for (;;) {
    const held = await readHeld(projectId, MAX_SPANS_PER_WRITE);
    if (held.length === 0) return;
    const spans = held.map((text) => JSON.parse(text) as SpanEvent);
    try {
      await persistSpans(spans, { rowsSaved: true });
    } catch (error) {
      if (!(error instanceof Error && error.message.includes("Server Error"))) throw error;
      // The function refused the group, which one span can cause. The others are added, and that one is given up.
      for (const span of spans) await persistSpans([span], { rowsSaved: true }).catch((reason) => reportHandledError("adding one held span to its run", reason));
    }
    await removeHeld(projectId, held);
    if (held.length < MAX_SPANS_PER_WRITE) return;
  }
}

/** Adds spans whose server stopped before it could, and those of a write that failed. */
export async function sweepHeld() {
  for (const projectId of await heldProjects(Date.now() - LEFT_BEHIND_MS)) await addHeld(projectId);
}

export function startHeldSweep() {
  setInterval(() => void sweepHeld().catch(() => undefined), LEFT_BEHIND_MS).unref();
}
