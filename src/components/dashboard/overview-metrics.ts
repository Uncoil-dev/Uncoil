import { RUN_TREND_LIMIT, bucketRunsByDay, lastDays, utcDayKey } from "@/lib/run-trend";
import { formatErrorRate } from "./tracing/format";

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
  return toRunTrendPoints(bucketRunsByDay(range, runs, now));
}

function toRunTrendPoints(days: Array<{ day: string; runs: number; failed: number }>) {
  return days.map(({ day, runs: total, failed }) => ({
    day,
    runs: total,
    failureRate: total ? Math.round((failed / total) * 100) : 0,
  }));
}

/** Run chart, failure rate and card note for the overview from the per-day counts of the whole range. */
export function summarizeRunTrend(
  range: number,
  trend: { days: Array<{ day: string; runs: number; failed: number }>; capped: boolean } | null | undefined,
  now: Date = new Date(),
) {
  const days = trend?.days ?? bucketRunsByDay(range, [], now);
  const totalRuns = days.reduce((sum, point) => sum + point.runs, 0);
  const failedRuns = days.reduce((sum, point) => sum + point.failed, 0);
  const window = `in the last ${plural(range, "day")}`;
  return {
    series: toRunTrendPoints(days),
    totalRuns,
    failedRuns,
    failureRate: formatErrorRate(failedRuns, totalRuns),
    note: trend?.capped
      ? `From the latest ${RUN_TREND_LIMIT.toLocaleString("en-US")} runs`
      : totalRuns
        ? `${plural(totalRuns, "run")} ${window}`
        : `No runs ${window}`,
  };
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
