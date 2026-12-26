import type { Doc } from "./_generated/dataModel";

export type AlertMetric = Doc<"alertRules">["metric"];
export type SpikeRun = { runId: string; costUsd: number; unknownCostSteps?: number; status: string; /** What a failed run said went wrong, with secrets hidden. */ error?: string };
export type TopRuns = Doc<"alertStats">["top"];
/** What happened in one minute of one environment. `at` is the start of the minute. */
export type MinuteStats = {
  at: number; environment: string; runs: number; failedRuns: number; failedSteps: number; costUsd: number; maxSteps: number;
  /** Finished runs whose answer looks wrong. */
  flaggedRuns?: number;
  /** How many runs finished per duration in milliseconds, see addDuration. */
  durations?: Record<string, number>;
  tops: TopRuns[];
};

export const MINUTE = 60_000;
/** A failed run waits this long before it counts, as failed-run messages do, because a retry often saves it within seconds. */
const FAILURE_SETTLE_MS = 90_000;
/** How often rules are checked (convex/crons.ts). */
const CHECK_EVERY_MS = 5 * MINUTE;
/** Above this many different durations in one minute they are stored a little coarser, so a row stays small. */
const MAX_DURATIONS_PER_MINUTE = 120;

/** Rounds up to three digits (20,040 ms becomes 20,100), or to two and a half. A duration over a round limit always stays over it. */
export function roundDuration(ms: number, coarse = false) {
  const whole = Math.ceil(ms);
  const unit = 10 ** Math.max(0, String(whole).length - 3) * (coarse && whole >= 100 ? 5 : 1);
  return Math.ceil(whole / unit) * unit;
}

/** Adds runs of one duration to a minute, or takes them back when `count` is negative. */
export function addDuration(counts: Record<string, number>, ms: number, count: number) {
  const next = { ...counts };
  const fine = String(roundDuration(ms));
  const key = count < 0 && !next[fine] ? String(roundDuration(ms, true)) : fine;
  next[key] = (next[key] ?? 0) + count;
  if (next[key] <= 0) delete next[key];
  if (Object.keys(next).length <= MAX_DURATIONS_PER_MINUTE) return next;
  const coarse: Record<string, number> = {};
  for (const [duration, n] of Object.entries(next)) {
    const to = roundDuration(Number(duration), true);
    coarse[to] = (coarse[to] ?? 0) + n;
  }
  return coarse;
}

/** The three highest entries, one per run. */
export function mergeTop(entries: TopRuns["cost"]) {
  const best = new Map<string, number>();
  for (const { runId, n } of entries) best.set(runId, Math.max(n, best.get(runId) ?? -Infinity));
  return [...best].map(([runId, n]) => ({ runId, n })).sort((a, b) => b.n - a.n).slice(0, 3);
}

export function isChangeMetric(metric: AlertMetric) {
  return metric === "failed_runs_change_pct" || metric === "cost_change_pct";
}

/**
 * Minutes a window really looks back. One as short as the time between two checks gets a minute more, so a step that
 * arrives up to a minute after it ended, just behind a check, is still there for the next check.
 */
const reach = (windowMinutes: number) => Math.max(windowMinutes, CHECK_EVERY_MS / MINUTE + 1);

/** How far back a rule needs counters. */
export function lookbackMs(metric: AlertMetric, windowMinutes: number) {
  return ((isChangeMetric(metric) ? 2 : 1) * (reach(windowMinutes) + 1) + FAILURE_SETTLE_MS / MINUTE + 1) * MINUTE;
}

/** The minutes a window covers, rounded out to whole minutes. */
function inWindow(minutes: MinuteStats[], windowMinutes: number, at: number, environment?: string) {
  const last = Math.floor(at / MINUTE) * MINUTE;
  const first = last - reach(windowMinutes) * MINUTE;
  return minutes.filter((minute) => minute.at >= first && minute.at <= last && (!environment || minute.environment === environment));
}

/**
 * How long the slowest 5% of runs took, in seconds, for a window that only moves forward: every call needs a later
 * `at` than the one before. Each minute is added once and taken out once, so a chart costs little more than one value.
 * `minutes` are sorted by time.
 */
function slowestOver(minutes: MinuteStats[], windowMinutes: number) {
  const position = new Map<string, number>();
  for (const { durations } of minutes) for (const ms in durations) if (!position.has(ms)) position.set(ms, 0);
  const values = [...position.keys()].map(Number).sort((a, b) => a - b);
  values.forEach((ms, index) => position.set(String(ms), index));
  const counts = new Float64Array(values.length);
  let total = 0;
  let low = 0;
  let high = 0;
  const add = ({ durations }: MinuteStats, sign: 1 | -1) => {
    for (const ms in durations) {
      counts[position.get(ms)!] += sign * durations[ms];
      total += sign * durations[ms];
    }
  };
  return (at: number) => {
    const last = Math.floor(at / MINUTE) * MINUTE;
    const first = last - reach(windowMinutes) * MINUTE;
    while (high < minutes.length && minutes[high].at <= last) add(minutes[high++], 1);
    while (low < high && minutes[low].at < first) add(minutes[low++], -1);
    if (total <= 0) return 0;
    let left = Math.ceil(total * 0.95);
    return values[counts.findIndex((count) => (left -= count) <= 0)] / 1000;
  };
}

/** The latest moment whose failures have all waited long enough to count. */
const settled = (at: number) => at - FAILURE_SETTLE_MS - MINUTE;

/** How many percent the window grew over the window right before it. 0 when the earlier window had nothing to compare to. */
function changePct(minutes: MinuteStats[], metric: "failed_runs" | "cost_usd", windowMinutes: number, at: number, environment?: string): number {
  const current = metricAt(minutes, metric, windowMinutes, at, environment);
  const previous = metricAt(minutes, metric, windowMinutes, at - (reach(windowMinutes) + 1) * MINUTE, environment);
  if (previous <= 0) return 0;
  return Math.round(((current - previous) / previous) * 100);
}

/** Value of `metric` at time `at`, looking back `windowMinutes`. The scheduled check, the page and the preview all use this. */
export function metricAt(minutes: MinuteStats[], metric: AlertMetric, windowMinutes: number, at: number, environment?: string): number {
  if (metric === "failed_runs_change_pct") return changePct(minutes, "failed_runs", windowMinutes, at, environment);
  if (metric === "cost_change_pct") return changePct(minutes, "cost_usd", windowMinutes, at, environment);
  const seen = inWindow(minutes, windowMinutes, metric === "failed_runs" ? settled(at) : at, environment);
  const sum = (field: "failedRuns" | "failedSteps" | "costUsd" | "flaggedRuns") => Math.max(0, seen.reduce((total, minute) => total + (minute[field] ?? 0), 0));
  switch (metric) {
    case "failed_runs": return sum("failedRuns");
    case "failed_steps": return sum("failedSteps");
    case "flagged_runs": return sum("flaggedRuns");
    // Not rounded to cents, so small spend still counts. This only removes floating point noise.
    case "cost_usd": return Math.round(sum("costUsd") * 1e6) / 1e6;
    case "max_steps_per_run": return seen.reduce((max, minute) => Math.max(max, minute.maxSteps), 0);
    case "slow_p95_seconds": return slowestOver(seen, windowMinutes)(at);
    default: {
      const latest = seen.reduce((max, minute) => (minute.runs > 0 ? Math.max(max, minute.at + MINUTE) : max), 0);
      return latest ? Math.min(windowMinutes, Math.max(0, Math.round((at - latest) / MINUTE))) : windowMinutes;
    }
  }
}

/** How many runs started inside the window. Used by the "at least N runs" floor so quiet periods don't trip rate-style alerts. */
export function runCountAt(minutes: MinuteStats[], windowMinutes: number, at: number, environment?: string) {
  return inWindow(minutes, windowMinutes, at, environment).reduce((total, minute) => total + minute.runs, 0);
}

/** True when the rule has no floor or the window saw at least `minRuns` runs. */
export function meetsRunFloor(minutes: MinuteStats[], minRuns: number | undefined, windowMinutes: number, at: number, environment?: string) {
  return !minRuns || runCountAt(minutes, windowMinutes, at, environment) >= minRuns;
}

const TOP_FOR: Partial<Record<AlertMetric, keyof TopRuns>> = {
  cost_usd: "cost", cost_change_pct: "cost", failed_runs: "failedRuns", failed_runs_change_pct: "failedRuns", failed_steps: "failedSteps", max_steps_per_run: "steps", flagged_runs: "flaggedRuns",
};

/** Whether single runs can explain an alert on this metric. */
export const hasTopRuns = (metric: AlertMetric) => TOP_FOR[metric] !== undefined;

/** Runs in the window that explain a cost, failure or step-count alert, worst first. Other metrics have no single run to blame. */
export function topRunIdsAt(minutes: MinuteStats[], metric: AlertMetric, windowMinutes: number, at: number, environment?: string): string[] {
  const name = TOP_FOR[metric];
  if (!name) return [];
  const best = new Map<string, number>();
  for (const { tops } of inWindow(minutes, windowMinutes, at, environment)) for (const { runId, n } of tops.flatMap((top) => top[name] ?? [])) best.set(runId, Math.max(n, best.get(runId) ?? -Infinity));
  return [...best].sort((a, b) => b[1] - a[1]).map(([runId]) => runId);
}

/** `points` evenly spaced values across the last `spanMinutes`, oldest first. Moments before `from` are left out. `minutes` are sorted by time. */
export function metricSeries(minutes: MinuteStats[], metric: AlertMetric, windowMinutes: number, now: number, environment?: string, { points = 30, spanMinutes = 24 * 60, from = -Infinity } = {}) {
  const slowest = metric === "slow_p95_seconds" ? slowestOver(minutes.filter((minute) => !environment || minute.environment === environment), windowMinutes) : undefined;
  return Array.from({ length: points }, (_, index) => (points > 1 ? now - ((points - 1 - index) * spanMinutes * MINUTE) / (points - 1) : now)).filter((at) => at >= from).map((at) => {
    return slowest ? slowest(at) : metricAt(minutes, metric, windowMinutes, at, environment);
  });
}

/** After a rule fires it cannot open another alert for this long. */
export const ALERT_COOLDOWN_MS = 30 * MINUTE;

export type ReplayRule = { metric: AlertMetric; threshold: number; windowMinutes: number; minRuns?: number; environment?: string };

/**
 * Runs the scheduled check over `from` to `to` as if the rule had existed: same values, floor, firing state and cooldown.
 * `series` holds the highest value checked in each of `buckets` equal slices, so a short spike is never skipped.
 * `from` must leave the rule's full lookback of counters before it.
 */
export function replayRule(all: MinuteStats[], rule: ReplayRule, from: number, to: number, buckets = 84) {
  const { metric, threshold, windowMinutes, minRuns, environment } = rule;
  const minutes = all.filter((minute) => !environment || minute.environment === environment).sort((a, b) => a.at - b.at);
  const lookback = lookbackMs(metric, windowMinutes);
  const slowest = metric === "slow_p95_seconds" ? slowestOver(minutes, windowMinutes) : undefined;
  const series: number[] = from < to ? new Array(buckets).fill(0) : [];
  let low = 0;
  let high = 0;
  let fires = 0;
  let peak = 0;
  let firing = false;
  let lastFiredAt = -Infinity;
  for (let at = to - Math.floor((to - from) / CHECK_EVERY_MS) * CHECK_EVERY_MS; series.length && at <= to; at += CHECK_EVERY_MS) {
    while (high < minutes.length && minutes[high].at <= at) high += 1;
    while (low < high && minutes[low].at < at - lookback) low += 1;
    const seen = minutes.slice(low, high);
    const value = slowest ? slowest(at) : metricAt(seen, metric, windowMinutes, at);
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
  return { series, fires, peak, runs: minutes.reduce((total, minute) => (minute.at + MINUTE > from && minute.at <= to ? total + minute.runs : total), 0) };
}

/** Dollars for a message. Spend under a cent keeps enough digits to be seen. */
const usd = (value: number) => `$${value > 0 && value < 0.01 ? String(Number(value.toPrecision(2))) : value.toFixed(2)}`;

export function describeBreach(rule: Pick<Doc<"alertRules">, "name" | "metric" | "threshold" | "windowMinutes">, value: number) {
  const per = rule.windowMinutes >= 1440 ? "day" : rule.windowMinutes === 60 ? "hour" : `${rule.windowMinutes} min`;
  switch (rule.metric) {
    case "failed_runs": return `${rule.name}: ${value} failed ${value === 1 ? "run" : "runs"} in the last ${per} (limit ${rule.threshold}).`;
    case "failed_steps": return `${rule.name}: ${value} failed ${value === 1 ? "step" : "steps"} in the last ${per} (limit ${rule.threshold}).`;
    case "flagged_runs": return `${rule.name}: ${value} ${value === 1 ? "answer looks" : "answers look"} wrong in the last ${per} (limit ${rule.threshold}).`;
    case "cost_usd": return `${rule.name}: ${usd(value)} spent in the last ${per} (limit $${rule.threshold}).`;
    case "slow_p95_seconds": return `${rule.name}: slowest 5% of runs took ${value}s (limit ${rule.threshold}s).`;
    case "max_steps_per_run": return `${rule.name}: a run took ${value} ${value === 1 ? "step" : "steps"} in the last ${per} (limit ${rule.threshold}).`;
    case "failed_runs_change_pct": return `${rule.name}: failed runs are up ${value}% on the ${per} before (limit ${rule.threshold}%).`;
    case "cost_change_pct": return `${rule.name}: spend is up ${value}% on the ${per} before (limit ${rule.threshold}%).`;
    default: return `${rule.name}: no runs for ${value} ${value === 1 ? "minute" : "minutes"} (limit ${rule.threshold}).`;
  }
}
