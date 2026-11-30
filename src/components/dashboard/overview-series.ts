type CostSeriesRun = {
  startedAt: string;
  totalCostUsd: number;
  spanCount: number;
};

function dayKey(value: string | number | Date): string | null {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
}

/** UTC day keys for the last `range` days, oldest first, ending on `now`'s UTC day. */
export function lastDays(range: number, now: Date = new Date()): string[] {
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: Math.max(0, Math.floor(range)) }, (_, index) =>
    new Date(todayUtc - (range - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

function finiteOrZero(value: number) {
  return Number.isFinite(value) ? value : 0;
}

export function buildDailyCostSeries(range: number, runs: CostSeriesRun[], now: Date = new Date()) {
  const days = lastDays(range, now);
  const byDay = new Map(days.map((day) => [day, { day, totalCostUsd: 0, spanCount: 0 }]));

  for (const run of runs) {
    const day = dayKey(run.startedAt);
    const bucket = day ? byDay.get(day) : undefined;
    if (!bucket) continue;
    bucket.totalCostUsd += finiteOrZero(run.totalCostUsd);
    bucket.spanCount += finiteOrZero(run.spanCount);
  }

  return days.map((day) => byDay.get(day)!);
}

export function buildRunTrendSeries(
  range: number,
  runs: Array<{ startedAt: string; status: string }>,
  now: Date = new Date(),
) {
  return lastDays(range, now).map((day) => {
    const dayRuns = runs.filter((run) => dayKey(run.startedAt) === day);
    return {
      day,
      runs: dayRuns.length,
      failureRate: dayRuns.length
        ? Math.round((dayRuns.filter((run) => run.status === "failed").length / dayRuns.length) * 100)
        : 0,
    };
  });
}

export function buildQualityTrendSeries(
  range: number,
  results: Array<{ createdAt?: number; status: string }>,
  now: Date = new Date(),
) {
  return lastDays(range, now).map((day) => {
    const dayResults = results.filter(
      (result) => result.createdAt !== undefined && dayKey(result.createdAt) === day,
    );
    return {
      day,
      passRate: dayResults.length
        ? (dayResults.filter((result) => result.status === "passed").length / dayResults.length) * 100
        : 0,
    };
  });
}
