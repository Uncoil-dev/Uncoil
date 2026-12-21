/**
 * Starts a trace's span request while the pointer rests on its row, so the panel usually has its steps by
 * the time the click lands. The open panel takes the waiting request instead of sending its own. Entries
 * live briefly (the panel's live poll keeps an open trace fresh) and failed reads are never kept.
 */
import { dashboardCache } from "@/lib/client-cache";

export type SpanRead = { ok: boolean; status: number; body: { spans?: unknown[]; unavailable?: boolean; error?: string } };

export const PREFETCH_TTL_MS = 15_000;
const MAX_ENTRIES = 20;
const reads = new Map<string, { at: number; read: Promise<SpanRead> }>();

// Entries belong to the signed-in identity the dashboard cache is scoped to. A change of identity (account
// switch or sign out) drops everything, and keys carry the scope so an old entry can never be read by another.
let seenScope: string | null = dashboardCache.stats().scope;
function syncScope() {
  const scope = dashboardCache.stats().scope;
  if (scope === seenScope) return;
  seenScope = scope;
  clearPrefetchedSpans();
}
dashboardCache.subscribe(syncScope);
const keyFor = (url: string) => `${seenScope ?? "signed-out"}\n${url}`;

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
  syncScope();
  const url = spansUrl(projectId, runId);
  const key = keyFor(url);
  const held = reads.get(key);
  if (held && now - held.at < PREFETCH_TTL_MS) return held.read;
  const read = readSpans(url, fetcher);
  if (held) reads.delete(key);
  reads.set(key, { at: now, read });
  // A failed request is dropped so the next hover or open tries again.
  const drop = () => { if (reads.get(key)?.read === read) reads.delete(key); };
  read.then((result) => { if (!result.ok || (result.body.unavailable && !result.body.spans?.length)) drop(); }, drop);
  if (reads.size > MAX_ENTRIES) reads.delete(reads.keys().next().value!);
  return read;
}

/** The request the panel uses on open: the hover's request when it is recent, otherwise a new one. */
export function takeSpans(projectId: string, runId: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<SpanRead> {
  const read = prefetchSpans(projectId, runId, fetcher, now);
  reads.delete(keyFor(spansUrl(projectId, runId)));
  return read;
}

/** The traces just above and below the open one in the list, which the arrow keys open next. */
export function neighbourRunIds(runIds: string[], selected: string | null): string[] {
  const index = selected ? runIds.indexOf(selected) : -1;
  if (index < 0) return [];
  return [runIds[index + 1], runIds[index - 1]].filter((id): id is string => Boolean(id));
}

/**
 * Steps of the traces opened most recently, so reopening one (Back to the list, then the same row, or the
 * previous trace) draws it at once while the panel asks the server for a fresh copy. Bounded by trace count
 * and by payload size; keys include the project, so one project's steps never show in another.
 */
const MAX_REMEMBERED = 6;
const MAX_REMEMBERED_CHARS = 8_000_000;
const REMEMBER_MS = 5 * 60_000;
type SizedSpan = { input?: string; output?: string; metadata?: string };
const loaded = new Map<string, { at: number; chars: number; spans: unknown[] }>();

function payloadChars(spans: unknown[]) {
  let chars = 0;
  for (const span of spans as SizedSpan[]) chars += 200 + (span.input?.length ?? 0) + (span.output?.length ?? 0) + (span.metadata?.length ?? 0);
  return chars;
}

export function rememberSpans(projectId: string, runId: string, spans: unknown[], now = Date.now()) {
  syncScope();
  const key = keyFor(spansUrl(projectId, runId));
  loaded.delete(key);
  const chars = payloadChars(spans);
  if (!spans.length || chars > MAX_REMEMBERED_CHARS) return;
  loaded.set(key, { at: now, chars, spans });
  let total = 0;
  for (const entry of loaded.values()) total += entry.chars;
  for (const [oldest, entry] of loaded) {
    if (loaded.size <= MAX_REMEMBERED && total <= MAX_REMEMBERED_CHARS) break;
    loaded.delete(oldest);
    total -= entry.chars;
  }
}

/** The steps last loaded for this trace, when they are recent enough to show while a fresh read runs. */
export function rememberedSpans<T>(projectId: string, runId: string, now = Date.now()): T[] | undefined {
  syncScope();
  const key = keyFor(spansUrl(projectId, runId));
  const entry = loaded.get(key);
  if (!entry) return undefined;
  if (now - entry.at > REMEMBER_MS) { loaded.delete(key); return undefined; }
  return entry.spans as T[];
}

export function clearPrefetchedSpans() {
  reads.clear();
  loaded.clear();
}
