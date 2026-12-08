const DAY_MS = 86_400_000;

/** Most runs the overview trend reads; past this the range shows its newest runs and says it is capped. */
export const RUN_TREND_LIMIT = 2000;

/** UTC calendar day (YYYY-MM-DD) of a timestamp, or null when it is not a valid date. */
export function utcDayKey(value: string | number | Date): string | null {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

/** The last `range` UTC calendar days ending at `now`, oldest first. */
export function lastDays(range: number, now: Date): string[] {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: range }, (_, index) =>
    new Date(end - (range - 1 - index) * DAY_MS).toISOString().slice(0, 10),
  );
}

/** Run and failure counts for each of the last `range` UTC days; runs outside the window are ignored. */
export function bucketRunsByDay(
  range: number,
  runs: Array<{ startedAt: string; status: string }>,
  now: Date = new Date(),
) {
  const byDay = new Map(lastDays(range, now).map((day) => [day, { day, runs: 0, failed: 0 }]));
  for (const run of runs) {
    const key = utcDayKey(run.startedAt);
    const bucket = key ? byDay.get(key) : undefined;
    if (!bucket) continue;
    bucket.runs += 1;
    if (run.status === "failed") bucket.failed += 1;
  }
  return [...byDay.values()];
}

/** 95th percentile duration of finished runs in milliseconds, or 0 when none have finished. */
export function p95DurationMs(runs: Array<{ startedAt: string; finishedAt?: string }>) {
  const durations = runs
    .map((run) => (run.finishedAt ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime() : NaN))
    .filter((duration) => Number.isFinite(duration) && duration >= 0)
    .sort((left, right) => left - right);
  if (!durations.length) return 0;
  return durations[Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)];
}
