import { describe, expect, it } from "vitest";
import { resumeProjectId, summarizeHubRuns } from "./hub-summary";

const now = Date.parse("2026-12-11T15:00:00Z");
const run = (createdAt: string, status: string, cost: number, extra = {}) => ({ createdAt, startedAt: createdAt, status, totalCostUsd: cost, ...extra });

describe("summarizeHubRuns", () => {
  it("splits today from the rest of the month and counts today's failures", () => {
    const s = summarizeHubRuns([
      run("2026-12-11T10:00:00Z", "completed", 0.5),
      run("2026-12-11T11:00:00Z", "failed", 0.25),
      run("2026-12-03T11:00:00Z", "completed", 2),
    ], now);
    expect(s).toMatchObject({ runsToday: 2, costToday: 0.75, failedToday: 1, monthCost: 2.75 });
    expect(s.lastActivityAt).toBe("2026-12-11T11:00:00Z");
  });

  it("leaves test traces out of counts and cost", () => {
    const s = summarizeHubRuns([run("2026-12-11T10:00:00Z", "failed", 1, { testTrace: true })], now);
    expect(s).toMatchObject({ runsToday: 0, failedToday: 0, monthCost: 0 });
  });

  it("does not count yesterday's late-night run as today", () => {
    expect(summarizeHubRuns([run("2026-12-10T23:59:59Z", "completed", 1)], now).runsToday).toBe(0);
  });
});

describe("resumeProjectId", () => {
  it("returns the stored project only while the account still has it", () => {
    expect(resumeProjectId(["a", "b"], "b")).toBe("b");
    expect(resumeProjectId(["a"], "gone")).toBeNull();
    expect(resumeProjectId(["a"], null)).toBeNull();
  });
});
