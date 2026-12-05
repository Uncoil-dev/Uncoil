/** Caption under the overview Spend tile: the window the figure covers, or its source when analytics are unavailable. */
export function spendDetail(rangeDays: number, fromSavedSummary: boolean) {
  return fromSavedSummary ? "Saved summary" : `Last ${rangeDays} days`;
}

export function buildLaunchPlan(
  projectId: string,
  state: {
    hasRuns: boolean;
    hasSpend: boolean;
    hasEvaluation: boolean;
    hasAlerts: boolean;
    tracingHref: string;
  },
) {
  return [
    { label: "Capture a first trace", complete: state.hasRuns, href: state.tracingHref },
    { label: "Review runtime cost", complete: state.hasSpend, href: `/dashboard/${projectId}/costs` },
    { label: "Add an evaluation", complete: state.hasEvaluation, href: `/dashboard/${projectId}/evaluators` },
    { label: "Set alert coverage", complete: state.hasAlerts, href: `/dashboard/${projectId}/alerts` },
  ];
}

/** UTC calendar day (YYYY-MM-DD) of a timestamp, or null when it is not a valid date. */
function utcDayKey(value: string | number | Date): string | null {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

/** The last `range` UTC calendar days ending at `now`, oldest first. */
function lastDays(range: number, now: Date): string[] {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: range }, (_, index) =>
    new Date(end - (range - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

/** Axis label for a YYYY-MM-DD chart bucket. Buckets are UTC days, so format in UTC to avoid showing the previous day west of UTC. */
export function formatChartDay(day: string) {
  return new Date(day).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function buildDailyCostSeries(
  range: number,
  runs: Array<{ startedAt: string; totalCostUsd: number; spanCount: number }>,
  now: Date = new Date(),
) {
  const days = lastDays(range, now);
  const byDay = new Map(days.map((day) => [day, { day, totalCostUsd: 0, spanCount: 0 }]));
  for (const run of runs) {
    const key = utcDayKey(run.startedAt);
    const bucket = key ? byDay.get(key) : undefined;
    if (!bucket) continue;
    bucket.totalCostUsd += run.totalCostUsd;
    bucket.spanCount += run.spanCount;
  }
  return days.map((day) => byDay.get(day)!);
}

export function buildRunTrendSeries(
  range: number,
  runs: Array<{ startedAt: string; status: string }>,
  now: Date = new Date(),
) {
  const byDay = new Map<string, { total: number; failed: number }>();
  for (const run of runs) {
    const key = utcDayKey(run.startedAt);
    if (!key) continue;
    const entry = byDay.get(key) ?? { total: 0, failed: 0 };
    entry.total += 1;
    if (run.status === "failed") entry.failed += 1;
    byDay.set(key, entry);
  }
  return lastDays(range, now).map((day) => {
    const entry = byDay.get(day);
    return {
      day,
      runs: entry?.total ?? 0,
      failureRate: entry ? Math.round((entry.failed / entry.total) * 100) : 0,
    };
  });
}

export function buildQualityTrendSeries(
  range: number,
  results: Array<{ createdAt?: number; status: string }>,
  now: Date = new Date(),
) {
  const byDay = new Map<string, { total: number; passed: number }>();
  for (const result of results) {
    const key = result.createdAt === undefined ? null : utcDayKey(result.createdAt);
    if (!key) continue;
    const entry = byDay.get(key) ?? { total: 0, passed: 0 };
    entry.total += 1;
    if (result.status === "passed") entry.passed += 1;
    byDay.set(key, entry);
  }
  return lastDays(range, now).map((day) => {
    const entry = byDay.get(day);
    return { day, passRate: entry ? (entry.passed / entry.total) * 100 : null };
  });
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** Text alternative for the run volume chart: totals plus the busiest and worst days. */
export function describeRunTrend(series: Array<{ day: string; runs: number; failureRate: number }>) {
  const total = series.reduce((sum, point) => sum + point.runs, 0);
  if (total === 0) return "Run volume chart. No runs in the selected window.";
  const busiest = series.reduce((best, point) => (point.runs > best.runs ? point : best));
  const worst = series.reduce((best, point) => (point.failureRate > best.failureRate ? point : best));
  const failure =
    worst.failureRate > 0
      ? `Highest failure rate ${worst.failureRate}% on ${formatChartDay(worst.day)}.`
      : "No failed runs.";
  return `Run volume chart. ${plural(total, "run")} over ${plural(series.length, "day")}. Busiest day ${formatChartDay(busiest.day)} with ${plural(busiest.runs, "run")}. ${failure}`;
}

/** Text alternative for the quality chart; days without results are skipped. */
export function describeQualityTrend(series: Array<{ day: string; passRate: number | null }>) {
  const scored = series.filter((point): point is { day: string; passRate: number } => point.passRate !== null);
  if (scored.length === 0) return "Quality score chart. No evaluation results in the selected window.";
  const first = scored[0];
  const last = scored[scored.length - 1];
  const rate = (value: number) => `${Math.round(value)}%`;
  if (scored.length === 1) {
    return `Quality score chart. Pass rate ${rate(first.passRate)} on ${formatChartDay(first.day)}.`;
  }
  return `Quality score chart. Pass rate ${rate(first.passRate)} on ${formatChartDay(first.day)}, ${rate(last.passRate)} on ${formatChartDay(last.day)}, across ${plural(scored.length, "scored day")}.`;
}

/** Text alternative for the spend chart. */
export function describeSpendTrend(series: Array<{ day: string; totalCostUsd: number }>) {
  const safe = (value: number) => (Number.isFinite(value) ? value : 0);
  const total = series.reduce((sum, point) => sum + safe(point.totalCostUsd), 0);
  if (total === 0) return "Spend chart. No spend in the selected window.";
  const peak = series.reduce((best, point) => (safe(point.totalCostUsd) > safe(best.totalCostUsd) ? point : best));
  const money = (value: number) => `$${value.toFixed(2)}`;
  return `Spend chart. ${money(total)} over ${plural(series.length, "day")}. Highest day ${formatChartDay(peak.day)} at ${money(safe(peak.totalCostUsd))}.`;
}
