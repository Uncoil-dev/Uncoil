// CI gate evaluator: decides pass/fail for a set of run summaries against thresholds. Pure; no I/O.

export interface CheckRun {
  /** "error" and "failed" count as failures. */
  status: string;
  durationMs?: number;
  costUsd?: number;
}

export interface CheckThresholds {
  /** Highest allowed share of failed runs, 0 to 1. */
  maxFailRate?: number;
  /** Highest allowed 95th percentile duration in milliseconds. */
  maxP95Latency?: number;
  /** Highest allowed average cost per run in USD. */
  maxAvgCost?: number;
  /** Highest allowed cost of any single run in USD. */
  maxCostPerRun?: number;
  /** Whether an empty run set passes. Defaults to false. */
  passWhenNoRuns?: boolean;
  /** Whether a limit passes when no run carries the data it measures (durations or costs). Defaults to false. */
  allowMissing?: boolean;
}

export interface CheckFailure {
  metric: "runs" | "failRate" | "p95Latency" | "avgCost" | "costPerRun";
  /** null when no run carried the data (noData is true). */
  actual: number | null;
  limit: number;
  noData?: boolean;
  reason: string;
}

export interface CheckResult {
  pass: boolean;
  runs: number;
  failures: CheckFailure[];
}

/** Nearest-rank percentile (p in 0..100) of a list of numbers; undefined when empty. */
export function percentile(values: number[], p: number): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

const isFailed = (run: CheckRun) => run.status === "error" || run.status === "failed";
const finite = (value: number | undefined): value is number => typeof value === "number" && Number.isFinite(value);

export function evaluateCheck(runs: CheckRun[], thresholds: CheckThresholds): CheckResult {
  const failures: CheckFailure[] = [];
  if (runs.length === 0) {
    if (!thresholds.passWhenNoRuns) {
      failures.push({ metric: "runs", actual: 0, limit: 1, reason: "no runs found to check" });
    }
    return { pass: failures.length === 0, runs: 0, failures };
  }

  const failRate = runs.filter(isFailed).length / runs.length;
  if (thresholds.maxFailRate !== undefined && failRate > thresholds.maxFailRate) {
    failures.push({ metric: "failRate", actual: failRate, limit: thresholds.maxFailRate, reason: `fail rate ${(failRate * 100).toFixed(1)}% is above ${(thresholds.maxFailRate * 100).toFixed(1)}%` });
  }

  const noData = (metric: "p95Latency" | "avgCost" | "costPerRun", limit: number, what: string) => {
    if (!thresholds.allowMissing) failures.push({ metric, actual: null, limit, noData: true, reason: `no data: no run reported ${what}, so ${metric} could not be checked` });
  };

  const p95 = percentile(runs.map((r) => r.durationMs).filter(finite), 95);
  if (thresholds.maxP95Latency !== undefined) {
    if (p95 === undefined) noData("p95Latency", thresholds.maxP95Latency, "a duration");
    else if (p95 > thresholds.maxP95Latency) failures.push({ metric: "p95Latency", actual: p95, limit: thresholds.maxP95Latency, reason: `p95 latency ${p95}ms is above ${thresholds.maxP95Latency}ms` });
  }

  const costs = runs.map((r) => r.costUsd).filter(finite);
  if (costs.length === 0) {
    if (thresholds.maxAvgCost !== undefined) noData("avgCost", thresholds.maxAvgCost, "a cost");
    if (thresholds.maxCostPerRun !== undefined) noData("costPerRun", thresholds.maxCostPerRun, "a cost");
  } else {
    const avg = costs.reduce((sum, c) => sum + c, 0) / costs.length;
    if (thresholds.maxAvgCost !== undefined && avg > thresholds.maxAvgCost) {
      failures.push({ metric: "avgCost", actual: avg, limit: thresholds.maxAvgCost, reason: `average cost $${avg.toFixed(4)} is above $${thresholds.maxAvgCost}` });
    }
    const max = Math.max(...costs);
    if (thresholds.maxCostPerRun !== undefined && max > thresholds.maxCostPerRun) {
      failures.push({ metric: "costPerRun", actual: max, limit: thresholds.maxCostPerRun, reason: `most expensive run $${max.toFixed(4)} is above $${thresholds.maxCostPerRun}` });
    }
  }

  return { pass: failures.length === 0, runs: runs.length, failures };
}
