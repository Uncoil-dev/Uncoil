import { describe, expect, it } from "vitest";

import { parseRunsWindowDays, runsWindowStartIso, topbarControlsFor } from "./dashboard-topbar-controls";

describe("topbarControlsFor", () => {
  it("shows range, environment and filters on the project overview", () => {
    expect(topbarControlsFor("/dashboard/abc")).toEqual({ range: true, environment: true, filters: true });
  });

  it("shows range and environment, not filters, on data pages", () => {
    expect(topbarControlsFor("/dashboard/abc/tracing")).toEqual({ range: true, environment: true, filters: false });
    expect(topbarControlsFor("/dashboard/abc/runs/xyz")).toEqual({ range: true, environment: true, filters: false });
  });

  it("hides all controls on setup and settings pages", () => {
    for (const page of ["quickstart", "billing", "api-keys", "settings", "manage", "docs"]) {
      expect(topbarControlsFor(`/dashboard/abc/${page}`)).toEqual({ range: false, environment: false, filters: false });
    }
  });
});

describe("runs time window", () => {
  it("keeps offered windows and falls back to 30 days for anything else", () => {
    expect(parseRunsWindowDays("1")).toBe("1");
    expect(parseRunsWindowDays(" 90 ")).toBe("90");
    for (const raw of [null, undefined, "", "abc", "0", "-5", "15", "1e9", "NaN"]) {
      expect(parseRunsWindowDays(raw)).toBe("30");
    }
  });

  it("builds a valid window start even for a malformed days param", () => {
    const now = Date.UTC(2026, 5, 10, 12);
    expect(runsWindowStartIso("1", now)).toBe("2026-06-09T12:00:00.000Z");
    expect(runsWindowStartIso("abc", now)).toBe("2026-05-11T12:00:00.000Z");
  });
});
