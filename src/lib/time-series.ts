// Chart data only carries the periods that have something in them. These put the empty ones back, so the time
// axis is continuous.

const DAY_MS = 86_400_000;

/** Start of a histogram bucket, whose name is a UTC timestamp without a zone. */
export const bucketStart = (bucket: string) => Date.parse(`${bucket.replace(" ", "T")}Z`);

/** Every period across the range, oldest first; `data` is null where nothing was recorded. */
export function fillBuckets<T extends { bucket: string }>(histogram: { bucketSeconds: number; buckets: T[] }, range?: { from: number; to: number }) {
  const step = histogram.bucketSeconds * 1000;
  const byStart = new Map(histogram.buckets.map((bucket) => [bucketStart(bucket.bucket), bucket]));
  const starts = new Set(byStart.keys());
  if (range) for (let at = Math.floor(range.from / step) * step; at <= range.to && starts.size < 500; at += step) starts.add(at);
  return [...starts].sort((a, b) => a - b).map((start) => ({ start, data: byStart.get(start) ?? null }));
}

/**
 * Whether a period with nothing in it starts before the history the project keeps. Its runs may have been
 * deleted, so it is unknown rather than zero.
 */
export function beforeHistory(start: number, now: number, keptDays: number | null) {
  return keptDays !== null && start < now - keptDays * DAY_MS;
}

/** Every UTC day (YYYY-MM-DD) the range touches, plus any other day that has data, oldest first. */
export function fillDays<T extends { day: string }>(rows: T[], range: { from: number; to: number }, empty: (day: string) => T): T[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  for (let at = Math.floor(range.from / DAY_MS) * DAY_MS; at <= range.to; at += DAY_MS) {
    const day = new Date(at).toISOString().slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, empty(day));
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}
