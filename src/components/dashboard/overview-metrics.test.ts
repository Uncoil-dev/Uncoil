import { describe, expect, it } from "vitest";
import {
  buildDailyCostSeries,
  buildLaunchPlan,
  buildQualityTrendSeries,
  buildRunTrendSeries,
  describeQualityTrend,
  describeRunTrend,
  describeSpendTrend,
  formatChartDay,
  spendDetail,
  summarizeRunTrend,
} from "./overview-metrics";

describe("spendDetail", () => {
  it("names the window the spend covers instead of claiming a saving", () => {
    expect(spendDetail(30, false)).toBe("Last 30 days");
    expect(spendDetail(7, false)).not.toMatch(/save/i);
  });

  it("says when the figure comes from the saved summary", () => {
    expect(spendDetail(30, true)).toBe("Saved summary");
  });
});

describe("buildLaunchPlan", () => {
  it("links evaluation and alert items straight to their pages", () => {
    const plan = buildLaunchPlan("p1", {
      hasRuns: false,
      hasSpend: false,
      hasEvaluation: false,
      hasAlerts: false,
      tracingHref: "/dashboard/p1/tracing",
    });
    const hrefs = Object.fromEntries(plan.map((item) => [item.label, item.href]));
    expect(hrefs["Add an evaluation"]).toBe("/dashboard/p1/evaluators");
    expect(hrefs["Set alert coverage"]).toBe("/dashboard/p1/alerts");
  });
});

describe("overview chart series", () => {
  const now = new Date("2026-03-10T01:30:00Z");

  it("leaves the pass rate empty on days with no results instead of plotting 0%", () => {
    const series = buildQualityTrendSeries(2, [{ createdAt: Date.parse("2026-03-10T00:10:00Z"), status: "passed" }], now);
    expect(series.map((point) => point.passRate)).toEqual([null, 100]);
  });

  it("labels a UTC day bucket with that same day in any time zone", () => {
    expect(formatChartDay("2026-03-10")).toBe("Mar 10");
  });

  it("buckets runs by UTC day, including offset timestamps, and skips invalid dates", () => {
    const runs = [
      { startedAt: "2026-03-09T23:30:00-05:00", status: "failed", totalCostUsd: 1, spanCount: 2 },
      { startedAt: "2026-03-10T00:10:00Z", status: "completed", totalCostUsd: 2, spanCount: 3 },
      { startedAt: "not a date", status: "failed", totalCostUsd: 9, spanCount: 9 },
    ];
    expect(buildRunTrendSeries(2, runs, now)).toEqual([
      { day: "2026-03-09", runs: 0, failureRate: 0 },
      { day: "2026-03-10", runs: 2, failureRate: 50 },
    ]);
    expect(buildDailyCostSeries(2, runs, now)).toEqual([
      { day: "2026-03-09", totalCostUsd: 0, spanCount: 0 },
      { day: "2026-03-10", totalCostUsd: 3, spanCount: 5 },
    ]);
  });

  it("returns zeroed buckets for empty data and computes pass rate per day", () => {
    expect(buildDailyCostSeries(3, [], now).map((d) => d.day)).toEqual(["2026-03-08", "2026-03-09", "2026-03-10"]);
    const results = [
      { createdAt: Date.parse("2026-03-10T00:00:00Z"), status: "passed" },
      { createdAt: Date.parse("2026-03-10T00:05:00Z"), status: "failed" },
      { status: "passed" },
    ];
    expect(buildQualityTrendSeries(1, results, now)).toEqual([{ day: "2026-03-10", passRate: 50 }]);
    expect(buildQualityTrendSeries(1, [], now)).toEqual([{ day: "2026-03-10", passRate: null }]);
  });
});

describe("summarizeRunTrend", () => {
  const day = (d: string, runs: number, failed: number) => ({ day: d, runs, failed });

  it("rates failures over the whole range so 1 failure in 300 runs is not 0%", () => {
    const summary = summarizeRunTrend(2, { days: [day("2026-03-09", 200, 1), day("2026-03-10", 100, 0)], capped: false });
    expect(summary.failureRate).toBe("0.3%");
    expect(summary.failedRuns).toBe(1);
    expect(summary.note).toBe("300 runs in the last 2 days");
    expect(summary.series).toEqual([
      { day: "2026-03-09", runs: 200, failureRate: 1 },
      { day: "2026-03-10", runs: 100, failureRate: 0 },
    ]);
  });

  it("says when the range was capped and has no rate without runs", () => {
    expect(summarizeRunTrend(7, { days: [day("2026-03-10", 2000, 0)], capped: true }).note).toBe("From the latest 2,000 runs");
    const empty = summarizeRunTrend(1, null);
    expect(empty.failureRate).toBe("—");
    expect(empty.note).toBe("No runs in the last 1 day");
    expect(empty.series).toHaveLength(1);
  });
});

describe("chart text alternatives", () => {
  it("summarises the run volume chart with its busiest and worst days", () => {
    const text = describeRunTrend([
      { day: "2026-03-09", runs: 4, failureRate: 25 },
      { day: "2026-03-10", runs: 1, failureRate: 0 },
    ]);
    expect(text).toContain("5 runs over 2 days");
    expect(text).toContain("Highest failure rate 25%");
    expect(describeRunTrend([{ day: "2026-03-10", runs: 0, failureRate: 0 }])).toContain("No runs");
  });

  it("skips unscored days and never prints NaN", () => {
    const text = describeQualityTrend([
      { day: "2026-03-08", passRate: null },
      { day: "2026-03-09", passRate: 50 },
      { day: "2026-03-10", passRate: 100 },
    ]);
    expect(text).toContain("50%");
    expect(text).toContain("100%");
    expect(text).not.toMatch(/NaN|null/);
    expect(describeQualityTrend([{ day: "2026-03-10", passRate: null }])).toContain("No evaluation results");
  });

  it("states total and peak spend, and an empty window", () => {
    const text = describeSpendTrend([
      { day: "2026-03-09", totalCostUsd: 1.5 },
      { day: "2026-03-10", totalCostUsd: 0.25 },
    ]);
    expect(text).toContain("$1.75");
    expect(text).toContain("at $1.50");
    expect(describeSpendTrend([])).toContain("No spend");
  });
});
