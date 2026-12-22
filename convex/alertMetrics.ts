import type { Doc } from "./_generated/dataModel";

export type AlertMetric = Doc<"alertRules">["metric"];
type Run = Pick<Doc<"agentRuns">, "runId" | "status" | "spanCount" | "totalCostUsd" | "errorCount" | "startedAt" | "finishedAt" | "failedAt" | "environment">;
export type SpikeRun = { runId: string; costUsd: number; status: string };

const MINUTE = 60_000;

function percentile95(values: number[]) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
}

export function isChangeMetric(metric: AlertMetric) {
  return metric === "failed_runs_change_pct" || metric === "cost_change_pct";
}

/** How many percent the window grew over the window right before it. 0 when the earlier window had nothing to compare to. */
function changePct(runs: Run[], metric: "failed_runs" | "cost_usd", windowMinutes: number, at: number, environment?: string): number {
  const current = metricAt(runs, metric, windowMinutes, at, environment);
  const previous = metricAt(runs, metric, windowMinutes, at - windowMinutes * MINUTE, environment);
  if (previous <= 0) return 0;
  return Math.round(((current - previous) / previous) * 100);
}

/** Runs that failed inside the window, by when they failed. Runs stored before that time was kept go by their start. */
function failedRunsIn(runs: Run[], from: number, at: number) {
  return runs.filter((run) => {
    const t = run.failedAt ?? Date.parse(run.startedAt);
    return run.status === "failed" && t > from && t <= at;
  });
}

/** Value of `metric` at time `at`, looking back `windowMinutes`. Runs must already be scoped to the project. */
export function metricAt(runs: Run[], metric: AlertMetric, windowMinutes: number, at: number, environment?: string): number {
  if (metric === "failed_runs_change_pct") return changePct(runs, "failed_runs", windowMinutes, at, environment);
  if (metric === "cost_change_pct") return changePct(runs, "cost_usd", windowMinutes, at, environment);
  const from = at - windowMinutes * MINUTE;
  const scoped = runs.filter((run) => !environment || run.environment === environment);
  if (metric === "failed_runs") return failedRunsIn(scoped, from, at).length;
  const times = scoped.map((run) => ({ run, t: Date.parse(run.startedAt) })).filter((entry) => Number.isFinite(entry.t) && entry.t <= at);
  if (metric === "minutes_without_runs") {
    const latest = times.reduce((max, entry) => Math.max(max, entry.t), 0);
    return latest ? Math.max(0, Math.round((at - latest) / MINUTE)) : windowMinutes;
  }
  const inWindow = times.filter((entry) => entry.t > from).map((entry) => entry.run);
  if (metric === "max_steps_per_run") return inWindow.reduce((max, run) => (Number.isFinite(run.spanCount) ? Math.max(max, run.spanCount) : max), 0);
  if (metric === "failed_steps") return inWindow.reduce((sum, run) => sum + (Number.isFinite(run.errorCount) ? run.errorCount ?? 0 : 0), 0);
  if (metric === "cost_usd") return Math.round(inWindow.reduce((sum, run) => sum + (Number.isFinite(run.totalCostUsd) ? run.totalCostUsd : 0), 0) * 100) / 100;
  const seconds = inWindow.flatMap((run) => {
    const ms = run.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : NaN;
    return Number.isFinite(ms) && ms >= 0 ? [ms / 1000] : [];
  });
  return Math.round(percentile95(seconds) * 10) / 10;
}

/** How many runs started inside the window. Used by the "at least N runs" floor so quiet periods don't trip rate-style alerts. */
export function runCountAt(runs: Run[], windowMinutes: number, at: number, environment?: string) {
  const from = at - windowMinutes * MINUTE;
  return runs.filter((run) => {
    const t = Date.parse(run.startedAt);
    return (!environment || run.environment === environment) && Number.isFinite(t) && t > from && t <= at;
  }).length;
}

/** True when the rule has no floor or the window saw at least `minRuns` runs. */
export function meetsRunFloor(runs: Run[], minRuns: number | undefined, windowMinutes: number, at: number, environment?: string) {
  return !minRuns || runCountAt(runs, windowMinutes, at, environment) >= minRuns;
}

const num = (value: number | undefined) => (Number.isFinite(value) ? (value as number) : 0);

/** Up to three runs in the window that explain a cost, failure or step-count alert, worst first. Other metrics have no single run to blame. */
export function topRunsAt(runs: Run[], metric: AlertMetric, windowMinutes: number, at: number, environment?: string, limit = 3): SpikeRun[] {
  const from = at - windowMinutes * MINUTE;
  const inWindow = runs.filter((run) => {
    const t = Date.parse(run.startedAt);
    return (!environment || run.environment === environment) && Number.isFinite(t) && t > from && t <= at;
  });
  const newest = (a: Run, b: Run) => Date.parse(b.startedAt) - Date.parse(a.startedAt);
  const picked =
    metric === "cost_usd" || metric === "cost_change_pct" ? inWindow.filter((run) => num(run.totalCostUsd) > 0).sort((a, b) => num(b.totalCostUsd) - num(a.totalCostUsd) || newest(a, b))
    : metric === "failed_runs" || metric === "failed_runs_change_pct" ? failedRunsIn(runs.filter((run) => !environment || run.environment === environment), from, at).sort(newest)
    : metric === "failed_steps" ? inWindow.filter((run) => num(run.errorCount) > 0).sort((a, b) => num(b.errorCount) - num(a.errorCount) || newest(a, b))
    : metric === "max_steps_per_run" ? [...inWindow].sort((a, b) => num(b.spanCount) - num(a.spanCount) || newest(a, b))
    : [];
  return picked.slice(0, limit).map((run) => ({ runId: run.runId, costUsd: Math.round(num(run.totalCostUsd) * 100) / 100, status: run.status }));
}

/** `points` evenly spaced values across the last `spanMinutes`, oldest first. */
export function metricSeries(runs: Run[], metric: AlertMetric, windowMinutes: number, now: number, environment?: string, points = 30, spanMinutes = 24 * 60) {
  return Array.from({ length: points }, (_, index) => {
    const at = points > 1 ? now - ((points - 1 - index) * spanMinutes * MINUTE) / (points - 1) : now;
    return metricAt(runs, metric, windowMinutes, at, environment);
  });
}

/** After a rule fires it cannot open another alert for this long. */
export const ALERT_COOLDOWN_MS = 30 * MINUTE;
/** How often rules are checked (convex/crons.ts). */
const CHECK_EVERY_MS = 5 * MINUTE;

export type ReplayRule = { metric: AlertMetric; threshold: number; windowMinutes: number; minRuns?: number; environment?: string };

/**
 * Runs the scheduled check over `from` to `to` as if the rule had existed: same values, floor, firing state and cooldown.
 * `series` holds the highest value checked in each of `buckets` equal slices, so a short spike is never skipped.
 * `from` must leave the rule's full lookback of runs before it.
 */
export function replayRule(allRuns: Run[], rule: ReplayRule, from: number, to: number, buckets = 84) {
  const { metric, threshold, windowMinutes, minRuns, environment } = rule;
  // `until` is the latest moment a run can still matter: a long run can fail well after it started.
  const runs = allRuns
    .filter((run) => !environment || run.environment === environment)
    .map((run) => {
      const t = Date.parse(run.startedAt);
      return { run, t, until: Math.max(t, (run as { failedAt?: number }).failedAt ?? t) };
    })
    .filter((entry) => Number.isFinite(entry.t))
    .sort((a, b) => a.t - b.t);
  // The scheduled check reads this far back, plus a minute.
  const lookbackMs = ((isChangeMetric(metric) ? 2 : 1) * windowMinutes + 1) * MINUTE;
  const series: number[] = from < to ? new Array(buckets).fill(0) : [];
  let recent: typeof runs = [];
  let high = 0;
  let fires = 0;
  let peak = 0;
  let firing = false;
  let lastFiredAt = -Infinity;
  for (let at = to - Math.floor((to - from) / CHECK_EVERY_MS) * CHECK_EVERY_MS; series.length && at <= to; at += CHECK_EVERY_MS) {
    while (high < runs.length && runs[high].t <= at) recent.push(runs[high++]);
    recent = recent.filter((entry) => entry.until >= at - lookbackMs);
    const seen = recent.map((entry) => entry.run);
    const value = metricAt(seen, metric, windowMinutes, at);
    const over = value > threshold && meetsRunFloor(seen, minRuns, windowMinutes, at);
    const bucket = Math.min(buckets - 1, Math.floor(((at - from) / (to - from)) * buckets));
    series[bucket] = Math.max(series[bucket], value);
    peak = Math.max(peak, value);
    if (!over) firing = false;
    else if (!firing && at - lastFiredAt >= ALERT_COOLDOWN_MS) {
      firing = true;
      lastFiredAt = at;
      fires += 1;
    }
  }
  return { series, fires, peak, runs: runs.filter((entry) => entry.t > from && entry.t <= to).length };
}

export function describeBreach(rule: Pick<Doc<"alertRules">, "name" | "metric" | "threshold" | "windowMinutes">, value: number) {
  const per = rule.windowMinutes >= 1440 ? "day" : rule.windowMinutes === 60 ? "hour" : `${rule.windowMinutes} min`;
  switch (rule.metric) {
    case "failed_runs": return `${rule.name}: ${value} failed ${value === 1 ? "run" : "runs"} in the last ${per} (limit ${rule.threshold}).`;
    case "failed_steps": return `${rule.name}: ${value} failed ${value === 1 ? "step" : "steps"} in the last ${per} (limit ${rule.threshold}).`;
    case "cost_usd": return `${rule.name}: $${value.toFixed(2)} spent in the last ${per} (limit $${rule.threshold}).`;
    case "slow_p95_seconds": return `${rule.name}: slowest 5% of runs took ${value}s (limit ${rule.threshold}s).`;
    case "max_steps_per_run": return `${rule.name}: a run took ${value} ${value === 1 ? "step" : "steps"} in the last ${per} (limit ${rule.threshold}).`;
    case "failed_runs_change_pct": return `${rule.name}: failed runs are up ${value}% on the ${per} before (limit ${rule.threshold}%).`;
    case "cost_change_pct": return `${rule.name}: spend is up ${value}% on the ${per} before (limit ${rule.threshold}%).`;
    default: return `${rule.name}: no runs for ${value} ${value === 1 ? "minute" : "minutes"} (limit ${rule.threshold}).`;
  }
}
