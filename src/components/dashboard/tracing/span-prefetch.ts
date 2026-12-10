/**
 * Starts a trace's span request while the pointer rests on its row, so the panel usually has its steps by
 * the time the click lands. The open panel takes the waiting request instead of sending its own. Entries
 * live briefly (the panel's live poll keeps an open trace fresh) and failed reads are never kept.
 */
export type SpanRead = { ok: boolean; status: number; body: { spans?: unknown[]; unavailable?: boolean; error?: string } };

export const PREFETCH_TTL_MS = 15_000;
const MAX_ENTRIES = 20;
const reads = new Map<string, { at: number; read: Promise<SpanRead> }>();

export function spansUrl(projectId: string, runId: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/spans`;
}

async function readSpans(url: string, fetcher: typeof fetch): Promise<SpanRead> {
  const response = await fetcher(url, { cache: "no-store" });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, body };
}

/** Starts (or reuses) the span request for one trace. */
export function prefetchSpans(projectId: string, runId: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<SpanRead> {
  const url = spansUrl(projectId, runId);
  const held = reads.get(url);
  if (held && now - held.at < PREFETCH_TTL_MS) return held.read;
  const read = readSpans(url, fetcher);
  reads.set(url, { at: now, read });
  // A failed request is dropped so the next hover or open tries again.
  const drop = () => { if (reads.get(url)?.read === read) reads.delete(url); };
  read.then((result) => { if (!result.ok) drop(); }, drop);
  if (reads.size > MAX_ENTRIES) reads.delete(reads.keys().next().value!);
  return read;
}

/** The request the panel uses on open: the hover's request when it is recent, otherwise a new one. */
export function takeSpans(projectId: string, runId: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<SpanRead> {
  const read = prefetchSpans(projectId, runId, fetcher, now);
  reads.delete(spansUrl(projectId, runId));
  return read;
}

/** The traces just above and below the open one in the list, which the arrow keys open next. */
export function neighbourRunIds(runIds: string[], selected: string | null): string[] {
  const index = selected ? runIds.indexOf(selected) : -1;
  if (index < 0) return [];
  return [runIds[index + 1], runIds[index - 1]].filter((id): id is string => Boolean(id));
}

export function clearPrefetchedSpans() {
  reads.clear();
}
