import { describe, expect, it } from "vitest";
import { buildDailyCostSeries, buildQualityTrendSeries, buildRunTrendSeries } from "./overview-series";

const now = new Date("2026-03-30T00:30:00Z");

describe("overview series", () => {
  it("returns consecutive UTC days across a daylight saving change", () => {
    const series = buildDailyCostSeries(4, [], now);
    expect(series.map((point) => point.day)).toEqual(["2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30"]);
  });

  it("ignores runs with unparseable timestamps and non-finite costs", () => {
    const series = buildDailyCostSeries(
      1,
      [
        { startedAt: "not a date", totalCostUsd: 5, spanCount: 1 },
        { startedAt: "2026-03-30T00:10:00Z", totalCostUsd: Number.NaN, spanCount: 2 },
        { startedAt: "2026-03-30T23:59:00Z", totalCostUsd: 1.5, spanCount: 3 },
      ],
      now,
    );
    expect(series).toEqual([{ day: "2026-03-30", totalCostUsd: 1.5, spanCount: 5 }]);
  });

  it("buckets runs and results by UTC day regardless of timestamp offset", () => {
    const trend = buildRunTrendSeries(
      1,
      [
        { startedAt: "2026-03-30T08:00:00+10:00", status: "failed" },
        { startedAt: "2026-03-30T00:05:00Z", status: "ok" },
      ],
      now,
    );
    expect(trend).toEqual([{ day: "2026-03-30", runs: 1, failureRate: 0 }]);
    expect(buildQualityTrendSeries(1, [{ createdAt: Date.parse("2026-03-30T01:00:00Z"), status: "passed" }, { createdAt: Number.NaN, status: "failed" }], now)).toEqual([
      { day: "2026-03-30", passRate: 100 },
    ]);
  });
});
