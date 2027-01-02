import type { DayUsage } from "./plan-limits";

/** What the quota route answers. `monthSpans` is the count that new data is refused on, null for plans without a limit. */
export type IngestQuotaAnswer = { day?: DayUsage | null; monthSpans?: number | null; available?: boolean };

/** Long enough that the parts of one page that ask together share a request, short enough that a refresh always asks again. */
const SHARED_MS = 5_000;
const recent = new Map<string, { at: number; answer: Promise<IngestQuotaAnswer | null> }>();

/** The project's quota, or null when it cannot be read. */
export function readIngestQuota(projectId: string, now = Date.now()): Promise<IngestQuotaAnswer | null> {
  const last = recent.get(projectId);
  if (last && now - last.at < SHARED_MS) return last.answer;
  const answer = fetch(`/api/projects/${projectId}/ingest-quota`, { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<IngestQuotaAnswer>) : null))
    .catch(() => null);
  recent.set(projectId, { at: now, answer });
  return answer;
}

/**
 * Usage with the count that decides when new data is refused. The saved runs can hold fewer spans: a run counts for the month it
 * began in, and a deleted project's runs are gone. `outsideRuns` is that difference.
 */
export function withCountedSpans<T extends { spans: number }>(usage: T, counted: number | null | undefined): T & { outsideRuns?: number } {
  return counted && counted > usage.spans ? { ...usage, spans: counted, outsideRuns: counted - usage.spans } : usage;
}
