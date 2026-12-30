export interface CriticalPathSpan {
  spanId: string;
  parentSpanId: string;
  spanType: string;
  label: string;
  startMs: number;
  latencyMs: number;
  costUsd: number;
}

export interface CriticalPathEntry extends CriticalPathSpan {
  endMs: number;
  /** Share of the run's wall-clock time (0-1). */
  share: number;
}

export interface CriticalPathResult {
  wallClockMs: number;
  /** Spans that set the run's duration, in execution order. */
  path: CriticalPathEntry[];
  pathSpanIds: Set<string>;
  /** Time on the path spent inside spans. */
  busyMs: number;
  /** Time on the path with no span running (waiting between steps). */
  idleMs: number;
  /** Total span time divided by wall-clock time; above 1 means work overlapped. */
  parallelism: number;
  /** Path spans ranked by duration, largest first. */
  bottlenecks: CriticalPathEntry[];
}

/** End time for ranking; a span with no usable duration ranks last and is never picked as an earlier step. */
function rankEnd(span: { endMs: number }) {
  return Number.isFinite(span.endMs) ? span.endMs : -Infinity;
}

/**
 * Finds the chain of spans that set the run's wall-clock time. Walking back from the
 * span that finished last, each step picks the latest-finishing span that ended before
 * the current one started. Spans that only wrap other spans are skipped, so a parent
 * never hides the children that did the work.
 */
export function criticalPath(spans: CriticalPathSpan[]): CriticalPathResult {
  const valid = spans.filter((span) => Number.isFinite(span.startMs));
  const parents = new Set(valid.map((span) => span.parentSpanId).filter(Boolean));
  const leaves = valid.filter((span) => !parents.has(span.spanId));
  const candidates = (leaves.length ? leaves : valid).map((span) => {
    const latencyMs = Math.max(0, span.latencyMs);
    return { ...span, latencyMs, endMs: span.startMs + latencyMs, share: 0 };
  });
  if (!candidates.length) {
    return { wallClockMs: 0, path: [], pathSpanIds: new Set(), busyMs: 0, idleMs: 0, parallelism: 0, bottlenecks: [] };
  }

  const startMs = Math.min(...candidates.map((span) => span.startMs));
  const endMs = Math.max(...candidates.map((span) => span.endMs));
  const wallClockMs = Math.max(1, endMs - startMs);

  // Spans ranked by end time (then duration), so each step back takes the first unused span that ended
  // before the current one started. Start times only fall along the walk, so the cursor never moves back
  // and the whole walk is one pass over the ranked list. Ties keep input order, as the sort is stable.
  const ranked = [...candidates].sort((a, b) => rankEnd(b) - rankEnd(a) || b.latencyMs - a.latencyMs);
  const path: CriticalPathEntry[] = [];
  const used = new Set<string>();
  let cursor = 0;
  let current: CriticalPathEntry | undefined = ranked[0];
  while (current) {
    path.push(current);
    used.add(current.spanId);
    const limit: number = current.startMs;
    while (cursor < ranked.length && (used.has(ranked[cursor]!.spanId) || !(ranked[cursor]!.endMs <= limit))) cursor++;
    current = ranked[cursor];
  }
  path.reverse();

  for (const entry of path) entry.share = entry.latencyMs / wallClockMs;
  const busyMs = path.reduce((sum, entry) => sum + entry.latencyMs, 0);
  const totalSpanMs = candidates.reduce((sum, span) => sum + span.latencyMs, 0);
  return {
    wallClockMs,
    path,
    pathSpanIds: used,
    busyMs,
    idleMs: Math.max(0, wallClockMs - busyMs),
    parallelism: totalSpanMs / wallClockMs,
    bottlenecks: [...path].sort((a, b) => b.latencyMs - a.latencyMs).slice(0, 5),
  };
}

type StoredSpan = { spanId: string; parentSpanId: string; spanType: string; createdAt: string; latencyMs: number; costUsd?: number };

function toPathSpans(spans: StoredSpan[]): CriticalPathSpan[] {
  return spans.map((span) => ({
    spanId: span.spanId, parentSpanId: span.parentSpanId, spanType: span.spanType, label: span.spanId,
    startMs: Date.parse(span.createdAt.includes("T") ? span.createdAt : `${span.createdAt.replace(" ", "T")}Z`),
    latencyMs: Number(span.latencyMs ?? 0), costUsd: Number(span.costUsd ?? 0),
  }));
}

const pathOfStored = (spans: StoredSpan[]) => criticalPath(toPathSpans(spans));

/** First start and last end over every step, the ones that wrap others included. */
function runBounds(spans: CriticalPathSpan[]) {
  let from = Infinity, to = -Infinity;
  for (const span of spans) {
    if (!Number.isFinite(span.startMs)) continue;
    from = Math.min(from, span.startMs);
    to = Math.max(to, span.startMs + Math.max(0, span.latencyMs));
  }
  return { from, to };
}

/**
 * The steps that set a trace's duration and its single slowest one, from spans as the trace panel
 * stores them. Empty for traces with fewer than two steps, or when the path covers every step
 * (nothing to tell apart).
 */
export function criticalSteps(spans: StoredSpan[]): { ids: Set<string>; slowestId: string | null } {
  const empty = { ids: new Set<string>(), slowestId: null };
  if (spans.length < 2) return empty;
  const { pathSpanIds, bottlenecks } = pathOfStored(spans);
  const top = bottlenecks[0];
  if (pathSpanIds.size >= spans.length) return { ids: new Set(), slowestId: top && top.latencyMs > 0 ? top.spanId : null };
  return { ids: pathSpanIds, slowestId: top && top.latencyMs > 0 ? top.spanId : null };
}

/** Below this, a difference between steps or a gap is timer noise. */
const NOTICEABLE_MS = 10;

/**
 * The longest step on a trace's critical path, from spans as the trace panel stores them
 * ("YYYY-MM-DD hh:mm:ss" UTC or ISO start times). Null when no step stands out: fewer than two steps, a step
 * under 10 ms or a tenth of the run, or one less than half again as long as the next.
 */
export function slowestStep(spans: StoredSpan[]): { spanId: string; latencyMs: number } | null {
  if (spans.length < 2) return null;
  const stored = toPathSpans(spans);
  const [top, next] = criticalPath(stored).bottlenecks;
  if (!top || top.latencyMs < NOTICEABLE_MS || top.latencyMs < 1.5 * (next?.latencyMs ?? 0)) return null;
  const { from, to } = runBounds(stored);
  return top.latencyMs * 10 >= to - from ? { spanId: top.spanId, latencyMs: top.latencyMs } : null;
}

/**
 * Time in a run that no step covers, when it is at least a quarter of the run. Steps that only wrap others do not
 * count as covering it. Null when the gap is small, or when the start times are too coarse to measure one.
 */
export function timeOutsideSteps(spans: StoredSpan[]): number | null {
  const stored = toPathSpans(spans).filter((span) => Number.isFinite(span.startMs));
  if (stored.length < 2 || stored.every((span) => span.startMs % 1000 === 0)) return null;
  const parents = new Set(stored.map((span) => span.parentSpanId).filter(Boolean));
  const working = stored.filter((span) => !parents.has(span.spanId)).sort((a, b) => a.startMs - b.startMs);
  const { from, to } = runBounds(stored);
  let covered = 0, reached = from;
  for (const span of working) {
    const end = span.startMs + Math.max(0, span.latencyMs);
    covered += Math.max(0, end - Math.max(reached, span.startMs));
    reached = Math.max(reached, end);
  }
  const outside = to - from - covered;
  // Durations are whole milliseconds, so each step can hide up to one.
  return outside >= NOTICEABLE_MS + working.length && outside * 4 >= to - from ? outside : null;
}
