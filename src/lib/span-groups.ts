import { holdSpans, whenCounted } from "@/lib/held-spans";
import { MAX_SPANS_PER_WRITE, persistSpan, persistSpans, type SpanEvent } from "@/lib/span-pipeline";

/** Most text one group carries, so a group of very large spans does not hold much memory at once. */
const MAX_GROUP_CHARS = 8_000_000;

/** A write that hangs holds back the project's next spans for this long at most: as long as the SDKs wait for an answer. */
export const MAX_TURN_MS = 10_000;

/** Most spans, and most text, that wait for one project. The sender of anything past that is asked to try again. */
export const MAX_WAITING_SPANS = 1_000;
const MAX_WAITING_CHARS = 50_000_000;
/** A span is given back after this wait. Its sender stopped waiting long ago, and its de-duplication claim lapses after 60 seconds. */
export const MAX_WAIT_MS = 30_000;

type Waiting = { since: number; span: SpanEvent; resolve: () => void; reject: (reason: unknown) => void };

/** Spans per project that arrived while an earlier write of that project was still going. No entry means nothing is being written. */
const waitingByProject = new Map<string, Waiting[]>();

const sizeOf = (span: SpanEvent) => span.input.length + span.output.length + (span.attachments?.length ?? 0);

function takeGroup(waiting: Waiting[]) {
  let chars = sizeOf(waiting[0].span);
  let count = 1;
  while (count < waiting.length && count < MAX_SPANS_PER_WRITE && (chars += sizeOf(waiting[count].span)) <= MAX_GROUP_CHARS) count++;
  return waiting.splice(0, count);
}

async function storeAlone({ span, resolve, reject }: Waiting) {
  await persistSpan(span, holdSpans).then(() => resolve(), reject);
}

/** True when the Convex function itself refused the group, which one span can cause. Collisions, timeouts and outages are not about any one span. */
const refusedByFunction = (error: unknown) => error instanceof Error && error.message.includes("Server Error");

async function storeGroup(group: Waiting[]) {
  if (group.length === 1) return storeAlone(group[0]);
  try {
    const refused = await persistSpans(group.map(({ span }) => span), { hold: holdSpans });
    for (const { span, resolve, reject } of group) if (refused.has(span)) reject(refused.get(span)); else resolve();
  } catch (error) {
    if (!refusedByFunction(error)) return group.forEach(({ reject }) => reject(error));
    // The spans come from separate requests, so one that cannot be saved must not fail the others.
    // What the group did save is remembered, so this does only the rest.
    for (const entry of group) await storeAlone(entry);
  }
}

async function storeWaiting(projectId: string, waiting: Waiting[]) {
  while (waiting.length > 0) {
    if (Date.now() - waiting[0].since > MAX_WAIT_MS) {
      waiting.shift()!.reject(new Error("The span waited too long to be stored"));
      continue;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const turnOver = new Promise<void>((resolve) => { timer = setTimeout(resolve, MAX_TURN_MS); });
    await Promise.race([storeGroup(takeGroup(waiting)), turnOver]);
    clearTimeout(timer);
  }
  waitingByProject.delete(projectId);
}

/**
 * Stores one span like `persistSpan`, but one project's writes take turns. Every span of a project adds to the
 * same monthly counter, so writes side by side collide, and their retries slow the database down for all projects.
 * A span that arrives alone is written at once. Those that arrive during a write go together in the next one.
 * Once its row is saved, a span is held for a few seconds and added to its run together with the next ones.
 */
export async function persistSpanInTurn(span: SpanEvent): Promise<void> {
  await storeInTurn(span);
  await whenCounted(span);
}

function storeInTurn(span: SpanEvent): Promise<void> {
  return new Promise((resolve, reject) => {
    const entry = { since: Date.now(), span, resolve, reject };
    const waiting = waitingByProject.get(span.projectDocId);
    if (waiting) {
      const full = waiting.length >= MAX_WAITING_SPANS || waiting.reduce((chars, { span: other }) => chars + sizeOf(other), sizeOf(span)) > MAX_WAITING_CHARS;
      if (full) reject(new Error("Too many spans of this project are waiting to be stored")); else waiting.push(entry);
      return;
    }
    const started = [entry];
    waitingByProject.set(span.projectDocId, started);
    void storeWaiting(span.projectDocId, started);
  });
}
