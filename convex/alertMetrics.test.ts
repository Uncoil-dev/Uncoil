import { expect, test } from "vitest";
import { addDuration, describeBreach, meetsRunFloor, metricAt, metricSeries, roundDuration, runCountAt, topRunIdsAt } from "./alertMetrics";
import { minutesFromRuns } from "./alertStats";

type Run = Parameters<typeof minutesFromRuns>[0][number];

const AT = Date.parse("2026-01-01T12:00:00.000Z");
const minutesAgo = (m: number) => new Date(AT - m * 60_000).toISOString();
const run = (over: Partial<Run> = {}): Run => ({ runId: Math.random().toString(), status: "completed", totalCostUsd: 0, spanCount: 1, startedAt: minutesAgo(1), environment: "production", ...over });
const count = (runs: Run[]) => minutesFromRuns(runs, AT);

test("topRunIdsAt picks up to three runs in the window that explain the metric", () => {
  const runs = [
    run({ runId: "cheap", totalCostUsd: 0.1 }),
    run({ runId: "old", totalCostUsd: 99, status: "failed", spanCount: 99, startedAt: minutesAgo(120) }),
    run({ runId: "big", totalCostUsd: 3, spanCount: 40 }),
    run({ runId: "fail1", status: "failed", totalCostUsd: 1, spanCount: 2, startedAt: minutesAgo(5) }),
    run({ runId: "fail2", status: "failed", totalCostUsd: 0.5, startedAt: minutesAgo(4) }),
    run({ runId: "free", totalCostUsd: 0, spanCount: 12 }),
    run({ runId: "staging", totalCostUsd: 50, environment: "staging" }),
  ];
  const ids = (metric: Parameters<typeof topRunIdsAt>[1], env?: string) => topRunIdsAt(count(runs), metric, 60, AT, env).slice(0, 3);
  expect(ids("cost_usd")).toEqual(["staging", "big", "fail1"]);
  expect(ids("cost_usd", "production")).toEqual(["big", "fail1", "fail2"]);
  expect(ids("failed_runs")).toEqual(["fail2", "fail1"]);
  expect(ids("max_steps_per_run")[0]).toBe("big");
  expect(ids("slow_p95_seconds")).toEqual([]);
});

test("metricAt returns zero or the window for empty runs", () => {
  expect(metricAt([], "failed_runs", 60, AT)).toBe(0);
  expect(metricAt([], "cost_usd", 60, AT)).toBe(0);
  expect(metricAt([], "slow_p95_seconds", 60, AT)).toBe(0);
  expect(metricAt([], "minutes_without_runs", 60, AT)).toBe(60);
});

test("metricAt counts failed runs inside the window only", () => {
  const runs = [
    run({ status: "failed", startedAt: minutesAgo(5) }),
    run({ status: "failed", startedAt: minutesAgo(90) }),
    run({ status: "completed", startedAt: minutesAgo(5) }),
    run({ status: "failed", startedAt: new Date(AT + 60_000).toISOString() }),
    run({ status: "failed", startedAt: "not a date" }),
  ];
  expect(metricAt(count(runs), "failed_runs", 60, AT)).toBe(1);
});

test("metricAt filters by environment and keeps small spend", () => {
  const runs = [
    run({ totalCostUsd: 0.111 }),
    run({ totalCostUsd: 0.222 }),
    run({ totalCostUsd: 5, environment: "staging" }),
  ];
  expect(metricAt(count(runs), "cost_usd", 60, AT, "production")).toBe(0.333);
  expect(metricAt(count(runs), "cost_usd", 60, AT, "staging")).toBe(5);
  expect(metricAt(count(runs), "cost_usd", 60, AT, "unknown-env")).toBe(0);
  expect(metricAt(count(runs), "cost_usd", 60, AT)).toBe(5.333);
});

test("metricAt ignores non-finite run costs so one bad run cannot hide a cost breach", () => {
  const runs = [run({ totalCostUsd: 4 }), run({ totalCostUsd: Number.NaN }), run({ totalCostUsd: 2 })];
  expect(metricAt(count(runs), "cost_usd", 60, AT)).toBe(6);
});

test("metricAt computes p95 duration and skips unfinished or negative runs", () => {
  const runs = Array.from({ length: 20 }, (_, i) =>
    run({ startedAt: minutesAgo(10), finishedAt: new Date(AT - 10 * 60_000 + (i + 1) * 1000).toISOString() }),
  );
  runs.push(run({ finishedAt: undefined }), run({ startedAt: minutesAgo(10), finishedAt: minutesAgo(11) }));
  expect(metricAt(count(runs), "slow_p95_seconds", 60, AT)).toBe(19);
});

test("metricAt reports whole minutes since the minute of the latest run ended", () => {
  const runs = [run({ startedAt: minutesAgo(30) }), run({ startedAt: minutesAgo(10) })];
  expect(metricAt(count(runs), "minutes_without_runs", 60, AT)).toBe(9);
  expect(metricAt(count(runs), "minutes_without_runs", 60, AT, "staging")).toBe(60);
});

test("metricSeries returns ordered points and handles empty input", () => {
  const runs = [run({ status: "failed", startedAt: minutesAgo(5) })];
  const series = metricSeries(count(runs), "failed_runs", 60, AT, undefined, { points: 3, spanMinutes: 120 });
  expect(series).toEqual([0, 0, 1]);
  expect(metricSeries([], "cost_usd", 60, AT).length).toBe(30);
  expect(metricSeries([], "cost_usd", 60, AT, undefined, { points: 0 })).toEqual([]);
});

test("max_steps_per_run takes the largest run in the window and describes the breach", () => {
  const runs = [run({ spanCount: 40 }), run({ spanCount: 120, startedAt: minutesAgo(30) }), run({ spanCount: 500, startedAt: minutesAgo(90) })];
  expect(metricAt(count(runs), "max_steps_per_run", 60, AT)).toBe(120);
  expect(metricAt([], "max_steps_per_run", 60, AT)).toBe(0);
  const message = describeBreach({ name: "Long runs", metric: "max_steps_per_run", threshold: 100, windowMinutes: 60 }, 120);
  expect(message).toMatch(/120 steps/);
});

test("metricSeries with a single point returns the current value instead of NaN times", () => {
  const runs = [run({ status: "failed", startedAt: minutesAgo(5) })];
  expect(metricSeries(count(runs), "failed_runs", 60, AT, undefined, { points: 1 })).toEqual([1]);
});

test("metricAt handles window edges, future runs and unparsable times", () => {
  const runs = [
    run({ status: "failed", startedAt: minutesAgo(70) }),
    run({ status: "failed", startedAt: minutesAgo(59) }),
    run({ status: "failed", startedAt: minutesAgo(-5) }),
    run({ status: "failed", startedAt: "not a date" }),
  ];
  expect(metricAt(count(runs), "failed_runs", 60, AT)).toBe(1);
});

test("metricAt keeps cost sums and step maxima finite and handles a zero-run window", () => {
  const runs = [run({ totalCostUsd: 0.1 }), run({ totalCostUsd: 0.2 }), run({ spanCount: Number.NaN }), run({ spanCount: 7 })];
  expect(metricAt(count(runs), "cost_usd", 60, AT)).toBe(0.3);
  expect(metricAt(count(runs), "max_steps_per_run", 60, AT)).toBe(7);
  expect(metricAt([], "slow_p95_seconds", 60, AT)).toBe(0);
});

test("failed_steps counts error steps even in runs that recovered, and blames the worst runs", () => {
  const runs = [run({ runId: "two", errorCount: 2 }), run({ runId: "one", errorCount: 1, startedAt: minutesAgo(20) }), run({ startedAt: minutesAgo(5) }), run({ errorCount: 9, startedAt: minutesAgo(90) })];
  expect(metricAt(count(runs), "failed_steps", 60, AT)).toBe(3);
  expect(topRunIdsAt(count(runs), "failed_steps", 60, AT)).toEqual(["two", "one"]);
  expect(describeBreach({ name: "Steps", metric: "failed_steps", threshold: 0, windowMinutes: 60 }, 1)).toMatch(/1 failed step in the last hour/);
});

test("the run floor ignores quiet windows and counts only runs in scope", () => {
  const runs = [run({ startedAt: minutesAgo(5) }), run({ startedAt: minutesAgo(10), environment: "staging" }), run({ startedAt: minutesAgo(90) })];
  expect(runCountAt(count(runs), 60, AT)).toBe(2);
  expect(runCountAt(count(runs), 60, AT, "production")).toBe(1);
  expect(meetsRunFloor(count(runs), undefined, 60, AT)).toBe(true);
  expect(meetsRunFloor(count(runs), 2, 60, AT)).toBe(true);
  expect(meetsRunFloor(count(runs), 3, 60, AT)).toBe(false);
});

test("change-vs-before metrics compare the window with the one just before it", () => {
  const runs = [
    run({ status: "failed", startedAt: minutesAgo(10) }),
    run({ status: "failed", startedAt: minutesAgo(20) }),
    run({ status: "failed", startedAt: minutesAgo(30) }),
    run({ status: "failed", startedAt: minutesAgo(90), totalCostUsd: 1 }),
    run({ status: "completed", startedAt: minutesAgo(10), totalCostUsd: 3 }),
  ];
  expect(metricAt(count(runs), "failed_runs_change_pct", 60, AT)).toBe(200);
  expect(metricAt(count(runs), "cost_change_pct", 60, AT)).toBe(200);
  expect(metricAt(count([run({ status: "failed", startedAt: minutesAgo(10) })]), "failed_runs_change_pct", 60, AT)).toBe(0);
  expect(describeBreach({ name: "R", threshold: 50, windowMinutes: 60, metric: "cost_change_pct" }, 200)).toBe("R: spend is up 200% on the hour before (limit 50%).");
});

test("a duration never rounds down past a limit, and a limit of up to three digits compares exactly", () => {
  expect(roundDuration(20_000)).toBe(20_000);
  expect(roundDuration(20_001)).toBe(20_100);
  expect(roundDuration(1_234_567)).toBe(1_240_000);
  expect(roundDuration(12_340, true)).toBe(12_500);
  const slow = (ms: number) => metricAt(count([run({ startedAt: minutesAgo(10), finishedAt: new Date(AT - 600_000 + ms).toISOString() })]), "slow_p95_seconds", 60, AT);
  expect(slow(20_000)).toBe(20);
  expect(slow(20_001)).toBeGreaterThan(20);
});

test("durations of a busy minute stay few, keep their total and can be taken back", () => {
  let counts: Record<string, number> = {};
  for (let i = 0; i < 2_000; i += 1) counts = addDuration(counts, 1_000 + i * 37, 1);
  expect(Object.keys(counts).length).toBeLessThan(400);
  expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(2_000);
  counts = addDuration(counts, 1_000 + 37 * 1_500, -1);
  expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(1_999);
});

test("spend under a cent is shown instead of $0.00", () => {
  expect(describeBreach({ name: "R", metric: "cost_usd", threshold: 0, windowMinutes: 60 }, 0.004)).toBe("R: $0.004 spent in the last hour (limit $0).");
});

test("the slowest-runs chart gives the same values as looking at each moment on its own", () => {
  const runs = Array.from({ length: 300 }, (_, i) => run({ startedAt: minutesAgo(i % 170), runId: `r${i}`, environment: i % 3 ? "prod" : "dev", finishedAt: new Date(AT - (i % 170) * 60_000 + ((i * 37) % 50) * 1_000).toISOString() }));
  const minutes = count(runs);
  for (const environment of [undefined, "dev"]) {
    const alone = Array.from({ length: 30 }, (_, i) => metricAt(minutes, "slow_p95_seconds", 20, AT - ((29 - i) * 180 * 60_000) / 29, environment));
    expect(new Set(alone).size).toBeGreaterThan(5);
    expect(metricSeries(minutes, "slow_p95_seconds", 20, AT, environment, { spanMinutes: 180 })).toEqual(alone);
  }
});
