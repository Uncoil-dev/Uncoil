import { describe, expect, it } from "vitest";
import { evaluateCheck, percentile, type CheckRun } from "../src/check";

const ok = (durationMs: number, costUsd: number): CheckRun => ({ status: "success", durationMs, costUsd });

describe("percentile", () => {
  it("uses nearest rank", () => {
    const values = Array.from({ length: 20 }, (_, i) => (i + 1) * 100);
    expect(percentile(values, 95)).toBe(1900);
    expect(percentile([5], 95)).toBe(5);
    expect(percentile([], 95)).toBeUndefined();
  });
});

describe("evaluateCheck", () => {
  it("passes when every metric is within its limit", () => {
    const result = evaluateCheck([ok(100, 0.01), ok(200, 0.03)], { maxFailRate: 0.1, maxP95Latency: 200, maxAvgCost: 0.02, maxCostPerRun: 0.03 });
    expect(result).toEqual({ pass: true, runs: 2, failures: [] });
  });

  it("reports each breached metric with its reason", () => {
    const runs = [{ status: "error", durationMs: 5000, costUsd: 1 }, ok(100, 0.01)];
    const result = evaluateCheck(runs, { maxFailRate: 0.25, maxP95Latency: 1000, maxAvgCost: 0.1, maxCostPerRun: 0.5 });
    expect(result.pass).toBe(false);
    expect(result.failures.map((f) => f.metric)).toEqual(["failRate", "p95Latency", "avgCost", "costPerRun"]);
    expect(result.failures[0].reason).toBe("fail rate 50.0% is above 25.0%");
  });

  it("treats failed and error as failures but not other statuses", () => {
    const runs = [{ status: "failed" }, { status: "error" }, { status: "running" }, { status: "success" }];
    expect(evaluateCheck(runs, { maxFailRate: 0.5 }).pass).toBe(true);
    expect(evaluateCheck(runs, { maxFailRate: 0.4 }).pass).toBe(false);
  });

  it("fails on no runs unless passWhenNoRuns is set", () => {
    expect(evaluateCheck([], { maxFailRate: 0.1 }).failures[0].metric).toBe("runs");
    expect(evaluateCheck([], { maxFailRate: 0.1, passWhenNoRuns: true })).toEqual({ pass: true, runs: 0, failures: [] });
  });

  it("fails a limit with no data behind it, with a reason per metric", () => {
    const result = evaluateCheck([{ status: "success" }], { maxP95Latency: 1, maxAvgCost: 0, maxCostPerRun: 0 });
    expect(result.pass).toBe(false);
    expect(result.failures.map((f) => [f.metric, f.noData, f.actual])).toEqual([["p95Latency", true, null], ["avgCost", true, null], ["costPerRun", true, null]]);
    expect(result.failures[0].reason).toMatch(/^no data: no run reported a duration/);
  });

  it("passes limits with no data when allowMissing is set", () => {
    expect(evaluateCheck([{ status: "success" }], { maxP95Latency: 1, maxAvgCost: 0, allowMissing: true }).pass).toBe(true);
  });

  it("only flags the metric that is missing", () => {
    const result = evaluateCheck([{ status: "success", durationMs: 5 }], { maxP95Latency: 10, maxAvgCost: 1 });
    expect(result.failures.map((f) => f.metric)).toEqual(["avgCost"]);
  });

  it("ignores limits that are not set", () => {
    expect(evaluateCheck([{ status: "error" }], {}).pass).toBe(true);
  });
});
