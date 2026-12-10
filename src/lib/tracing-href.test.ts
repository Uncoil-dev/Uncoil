import { describe, expect, it } from "vitest";
import { bucketToRunsHref, runsSortTracingHref, tracingHref } from "./tracing-href";

describe("tracingHref", () => {
  it("opens Tracing on the errors-only filter for the chosen window", () => {
    expect(tracingHref("p1", 7, { status: "error" })).toBe("/dashboard/p1/tracing?status=error&range=7d");
  });

  it("sorts slowest first for the latency tile", () => {
    expect(tracingHref("p1", 30, { sort: "latency", dir: "desc" })).toBe("/dashboard/p1/tracing?sort=latency&dir=desc&range=30d");
  });

  it("uses the 24-hour range for a one-day window", () => {
    expect(tracingHref("p1", 1)).toBe("/dashboard/p1/tracing?range=24h");
  });
});

describe("runsSortTracingHref", () => {
  it("opens Tracing with the same sort over every run in the window", () => {
    expect(runsSortTracingHref("p1", "cost", "7")).toBe("/dashboard/p1/tracing?sort=cost&dir=desc&range=7d");
    expect(runsSortTracingHref("p1", "duration", "30")).toBe("/dashboard/p1/tracing?sort=latency&dir=desc&range=30d");
    expect(runsSortTracingHref("p1", "spans", "1")).toBe("/dashboard/p1/tracing?sort=steps&dir=desc&range=24h");
  });

  it("has no link for the newest-first view, which already pages through every run", () => {
    expect(runsSortTracingHref("p1", "newest", "30")).toBeNull();
  });
});

describe("bucketToRunsHref", () => {
  it("opens Tracing on the UTC day of the clicked bucket", () => {
    const from = Date.UTC(2026, 11, 3);
    expect(bucketToRunsHref("p1", "2026-12-03")).toBe(`/dashboard/p1/tracing?from=${from}&to=${from + 86_400_000 - 1}`);
  });

  it("adds the failed-runs filter for the errors view", () => {
    expect(bucketToRunsHref("p1", "2026-12-03", { status: "error" })).toContain("status=error&from=");
  });

  it("has no link for a bucket that is not a day", () => {
    expect(bucketToRunsHref("p1", "not-a-day")).toBeNull();
    expect(bucketToRunsHref("p1", undefined)).toBeNull();
  });
});
