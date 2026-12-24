import { describe, expect, it } from "vitest";
import { failureChart, failureImpactView, pendingNotice } from "./failure-impact-view";
import { errorRateShare } from "@/components/dashboard/tracing/format";
import type { FailureImpactRow } from "./tinybird";

const row = (failureType: string, runs: number, previousRuns: number, costUsd = 0): FailureImpactRow => ({
  failureType, runs, previousRuns, costUsd, failed: 0, recovered: 0, users: 0, replied: 0, frustrated: 0, wastedAfterFailureUsd: 0, avgTimeToFailMs: 0,
});

describe("failureImpactView", () => {
  it("works out shares of failed runs, the trend and New, and ignores clean runs and unknown types", () => {
    const view = failureImpactView([row("", 80, 90), row("looped", 15, 10, 1), row("tool_error", 5, 0, 3), row("future_type", 9, 9)]);
    expect(view).toMatchObject({ allRuns: 109, failedRuns: 20, failedShare: 20 / 109, trend: 1, costUsd: 4 });
    expect(view.types.map((type) => [type.id, type.share, type.trend, type.isNew])).toEqual([["looped", 0.75, 0.5, false], ["tool_error", 0.25, null, true]]);
  });

  it("sorts by cost when asked, and leaves out a type that only had runs in the period before", () => {
    const view = failureImpactView([row("looped", 15, 10, 1), row("tool_error", 5, 0, 3), row("timed_out", 0, 4)], "cost");
    expect(view.types.map((type) => type.id)).toEqual(["tool_error", "looped"]);
    expect(view.trend).toBeCloseTo(20 / 14 - 1);
  });
});

it("shows no New marks when the period before had no failed runs at all", () => {
  expect(failureImpactView([row("looped", 3, 0), row("tool_error", 2, 0)]).types.some((type) => type.isNew)).toBe(false);
});

it("reports the same error rate as the Tracing page for the same runs", () => {
  // 11 runs: 5 clean, 1 flagged without an error step, 3 failed (one with no type), 2 recovered after a retry (one with no type).
  const tracing = errorRateShare({ traces: 11, errors: 3 });
  const view = failureImpactView([
    { ...row("", 7, 0), failed: 1, recovered: 1 }, { ...row("gave_up", 1, 0) },
    { ...row("tool_error", 3, 0), failed: 2, recovered: 1 },
  ]);
  expect(view.allRuns).toBe(11);
  expect(view.errorRate).toBe(tracing);
  expect(view.erroredRuns).toBe(3);
  expect(view.recoveredRuns).toBe(2);
});

it("keeps the raw trend but flags a sparse prior count", () => {
  const view = failureImpactView([row("looped", 12, 2), row("tool_error", 10, 5), row("gave_up", 3, 0)]);
  const byId = Object.fromEntries(view.types.map((type) => [type.id, type]));
  expect(byId.looped).toMatchObject({ trend: 5, trendSparse: true });
  expect(byId.tool_error).toMatchObject({ trend: 1, trendSparse: false });
  expect(byId.gave_up).toMatchObject({ trend: null, trendSparse: false });
  expect(failureImpactView([row("looped", 3, 1)])).toMatchObject({ trend: 2, trendSparse: true });
  expect(failureImpactView([row("looped", 30, 20)])).toMatchObject({ trend: 0.5, trendSparse: false });
});

describe("failureChart", () => {
  it("keeps the busiest types as their own bands and adds the rest up as Other", () => {
    const ids = ["looped", "timed_out", "tool_error", "gave_up", "model_call_failed", "bad_tool_input", "other_error"];
    const types = failureImpactView(ids.map((id, i) => row(id, 10 - i, 1))).types;
    const chart = failureChart(ids.map((id) => ({ bucket: "2026-12-09 10:00:00", failureType: id, runs: 2 })), types);
    expect(chart).toHaveLength(1);
    expect(chart[0].bands.map((band) => [band.id, band.runs])).toEqual([
      ["looped", 2], ["timed_out", 2], ["tool_error", 2], ["gave_up", 2], ["model_call_failed", 2], ["other", 4],
    ]);
  });

  it("keeps the days and hours with no failed runs, so the time line is true", () => {
    const types = failureImpactView([row("looped", 3, 0)]).types;
    const point = (bucket: string) => ({ bucket, failureType: "looped", runs: 1 });
    const at = (iso: string) => Date.parse(iso);
    const days = failureChart([point("2026-12-03 00:00:00"), point("2026-12-06 00:00:00")], types, { from: at("2026-12-01T15:00:00Z"), to: at("2026-12-08T00:00:00Z") });
    expect(days.map((day) => [day.bucket.slice(8, 10), day.bands[0].runs])).toEqual([
      ["01", 0], ["02", 0], ["03", 1], ["04", 0], ["05", 0], ["06", 1], ["07", 0],
    ]);
    const hours = failureChart([point("2026-12-09 11:00:00")], types, { from: at("2026-12-09T09:30:00Z"), to: at("2026-12-09T13:30:00Z") });
    expect(hours.map((hour) => [hour.bucket.slice(11, 13), hour.bands[0].runs])).toEqual([["09", 0], ["10", 0], ["11", 1], ["12", 0], ["13", 0]]);
  });
});

it("says which runs are still waiting instead of claiming there are none", () => {
  expect(pendingNotice({ runs: 0, failed: 0, ready: 0 })).toBeNull();
  expect(pendingNotice({ runs: 3, failed: 1, ready: 3 })?.title).toBe("1 failed run still being sorted");
  expect(pendingNotice({ runs: 1200, failed: 0, ready: 1200 })?.title).toBe("Still checking 1,200 runs");
});
