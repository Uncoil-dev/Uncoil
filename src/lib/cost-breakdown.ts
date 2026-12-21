/** Pure shaping helpers for the Costs page; every number comes from the analytics rows, nothing is estimated. */

export type CostSeriesRow = { bucket: string; model: string; costUsd: number };
export type StackedBucket = { start: number; total: number; parts: number[] };
export type StackedSeries = { models: string[]; buckets: StackedBucket[]; bucketMs: number };

export const NO_MODEL = "No model";
export const OTHER_MODELS = "Other";

const bucketStart = (bucket: string) => Date.parse(bucket.includes("T") ? bucket : `${bucket.replace(" ", "T")}Z`);

/**
 * Cost per bucket split by model: the `top` models by total spend get their own slice, the rest share "Other".
 * Empty buckets across the range are kept as zeros so a quiet day shows as a gap instead of being skipped.
 */
export function stackSeries(rows: CostSeriesRow[], bucketSeconds: number, range: { from: number; to: number }, top = 5): StackedSeries {
  const bucketMs = bucketSeconds * 1000;
  rows = rows.map((row) => (Number.isFinite(row.costUsd) ? row : { ...row, costUsd: 0 }));
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.model || NO_MODEL, (totals.get(row.model || NO_MODEL) ?? 0) + row.costUsd);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([model]) => model);
  const named = ranked.slice(0, top);
  const hasOther = ranked.length > top;
  const otherLabel = named.includes(OTHER_MODELS) ? `${OTHER_MODELS} (grouped)` : OTHER_MODELS;
  const models = hasOther ? [...named, otherLabel] : named;
  const index = new Map(named.map((model, position) => [model, position]));
  const byStart = new Map<number, number[]>();
  const starts = new Set<number>();
  for (const row of rows) {
    const start = bucketStart(row.bucket);
    if (!Number.isFinite(start)) continue;
    starts.add(start);
    const parts = byStart.get(start) ?? models.map(() => 0);
    parts[index.get(row.model || NO_MODEL) ?? models.length - 1] += row.costUsd;
    byStart.set(start, parts);
  }
  for (let at = Math.floor(range.from / bucketMs) * bucketMs; at <= range.to && starts.size < 500; at += bucketMs) starts.add(at);
  const buckets = [...starts].sort((a, b) => a - b).map((start): StackedBucket => {
    const parts = byStart.get(start) ?? models.map(() => 0);
    return { start, parts, total: parts.reduce((sum, value) => sum + value, 0) };
  });
  return { models, buckets, bucketMs };
}

/**
 * Spend a ranked list leaves out: steps with no value for the dimension, and values past the list's top rows.
 * Zero when the rows already account for the whole total, so the list and the headline always add up.
 */
export function ledgerRemainder(total: number, rows: Array<{ costUsd: number }>) {
  const rest = total - rows.reduce((sum, row) => sum + row.costUsd, 0);
  return rest > 1e-9 ? rest : 0;
}

/** Running total after each bucket. */
export function cumulative(values: number[]) {
  let sum = 0;
  return values.map((value) => (sum += value));
}

/** Change against the previous period in percent; null when there is nothing to compare with. */
export function changePercent(current: number, previous: number) {
  if (!(previous > 0)) return null;
  return ((current - previous) / previous) * 100;
}

/** Prior spend below this (ten cents) is too small to express a change as a percentage. */
export const MIN_COMPARABLE_USD = 0.10;

/** Change against the previous period: a percent, "none" when there was no prior spend, "tiny" when it was negligible. */
export function costChange(current: number, previous: number): { kind: "percent"; percent: number } | { kind: "none" } | { kind: "tiny" } {
  if (!(previous > 0)) return { kind: "none" };
  if (previous < MIN_COMPARABLE_USD) return { kind: "tiny" };
  return { kind: "percent", percent: ((current - previous) / previous) * 100 };
}

/**
 * Dollar amount with precision that shrinks as the value grows. The tier is picked from the rounded value, so an
 * amount just under a boundary (0.99999, 0.0099999) prints as "$1.00" / "$0.0100" rather than a longer "$1.0000".
 */
export function formatCostUsd(value: number) {
  if (!value || !Number.isFinite(value)) return "$0.00";
  if (value >= 99.995) return `$${value.toLocaleString("en", { maximumFractionDigits: 0 })}`;
  if (value >= 0.99995) return `$${value.toFixed(2)}`;
  if (value >= 0.0099995) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(6)}`;
}

/** Dollars per thousand tokens, or null when no tokens were recorded. */
export function costPerThousandTokens(costUsd: number, tokens: number) {
  return tokens > 0 ? (costUsd / tokens) * 1000 : null;
}

/** Dollars spent per trace that finished without an error, or null when none did. */
export function costPerSuccessfulTrace(costUsd: number, traces: number, erroredTraces: number) {
  const successes = traces - erroredTraces;
  return successes > 0 ? costUsd / successes : null;
}

const DAY_MS = 86_400_000;

/**
 * Linear month-end spend projection (UTC month). Sums buckets that start inside the current month and scales by
 * elapsed time. Returns null when the window does not reach back to the month start (spend so far would be
 * undercounted), when `to` is before the month start, or when less than one full day has elapsed.
 */
export function projectMonthEnd(buckets: { start: number; total: number }[], range: { from: number; to: number }, now: number) {
  const date = new Date(now);
  const monthStart = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const monthEnd = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  const elapsed = now - monthStart;
  if (elapsed < DAY_MS || range.from > monthStart || range.to < monthStart) return null;
  const spent = buckets.reduce((sum, bucket) => (bucket.start >= monthStart && bucket.start < monthEnd ? sum + bucket.total : sum), 0);
  return spent > 0 ? (spent / elapsed) * (monthEnd - monthStart) : null;
}

export type TurnCostInput = { runId: string; startedAt: string; totalCostUsd: number };
export type TurnCost = { turn: number; runId: string; costUsd: number; cumulativeUsd: number; share: number };

/** A session's runs in the order they started, numbered from 1, with each run's cost, the running total and its share of the session. */
export function sessionTurnCosts(runs: TurnCostInput[]): TurnCost[] {
  const costOf = (run: TurnCostInput) => (Number.isFinite(run.totalCostUsd) && run.totalCostUsd > 0 ? run.totalCostUsd : 0);
  const ordered = runs
    .map((run, position) => ({ run, position, at: Date.parse(run.startedAt) }))
    .sort((a, b) => (Number.isNaN(a.at) ? Infinity : a.at) - (Number.isNaN(b.at) ? Infinity : b.at) || a.position - b.position);
  const total = ordered.reduce((sum, { run }) => sum + costOf(run), 0);
  let running = 0;
  return ordered.map(({ run }, index) => {
    const costUsd = costOf(run);
    running += costUsd;
    return { turn: index + 1, runId: run.runId, costUsd, cumulativeUsd: running, share: total > 0 ? costUsd / total : 0 };
  });
}

/** Text alternative for the stacked spend chart: the bucket size the bars really use, the peak bucket and the window total. */
export function spendChartLabel(series: StackedSeries): string {
  const hourly = series.bucketMs < 86_400_000;
  const [name, unit] = hourly ? ["Hourly", "hour"] : ["Daily", "day"];
  const total = series.buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  if (!(total > 0)) return `${name} spend by model, no spend recorded`;
  const peak = Math.max(...series.buckets.map((bucket) => bucket.total));
  const count = series.buckets.length;
  return `${name} spend by model, peak ${formatCostUsd(peak)} per ${unit}, total ${formatCostUsd(total)} over ${count} ${unit}${count === 1 ? "" : "s"}`;
}

export type MetadataGroup = { key: string; traces: number; costUsd: number };

/** Metadata ledger rows with cost per run; runs without the key (stored as "(unset)") show as "(none)" and sort last. */
export function metadataLedger<T extends MetadataGroup>(rows: T[]): Array<T & { avgCostPerRunUsd: number }> {
  const withAverage = rows.map((row) => ({
    ...row,
    key: row.key === "(unset)" ? "(none)" : row.key,
    avgCostPerRunUsd: row.traces > 0 ? row.costUsd / row.traces : 0,
  }));
  return [...withAverage.filter((row) => row.key !== "(none)"), ...withAverage.filter((row) => row.key === "(none)")];
}
