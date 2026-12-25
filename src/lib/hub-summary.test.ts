import { describe, expect, it } from "vitest";
import { resumeProjectId, sortHubProjects, summarizeHubRuns, type HubProjectSummary } from "./hub-summary";

const now = Date.parse("2026-12-11T15:00:00Z");
const run = (createdAt: string, status: string, cost: number, extra = {}) => ({ createdAt, startedAt: createdAt, status, totalCostUsd: cost, ...extra });

describe("summarizeHubRuns", () => {
  it("splits the last 24 hours from the rest of the month and counts their failures", () => {
    const s = summarizeHubRuns([
      run("2026-12-11T10:00:00Z", "completed", 0.5),
      run("2026-12-11T11:00:00Z", "failed", 0.25),
      run("2026-12-03T11:00:00Z", "completed", 2),
    ], now);
    expect(s).toMatchObject({ runs24h: 2, cost24h: 0.75, failed24h: 1, monthCost: 2.75 });
    expect(s.lastActivityAt).toBe("2026-12-11T11:00:00Z");
  });

  it("leaves test traces out of counts and cost", () => {
    const s = summarizeHubRuns([run("2026-12-11T10:00:00Z", "failed", 1, { testTrace: true })], now);
    expect(s).toMatchObject({ runs24h: 0, failed24h: 0, monthCost: 0 });
  });

  it("counts steps with an unknown cost for the day and the month", () => {
    const s = summarizeHubRuns([
      run("2026-12-11T10:00:00Z", "completed", 0.5, { unknownCostSteps: 2 }),
      run("2026-12-03T11:00:00Z", "completed", 0, { unknownCostSteps: 3 }),
      run("2026-12-11T10:00:00Z", "completed", 0, { unknownCostSteps: 9, testTrace: true }),
    ], now);
    expect(s).toMatchObject({ cost24h: 0.5, unknownCost24h: 2, monthUnknownCost: 5 });
  });

  it("does not count a run from more than 24 hours ago", () => {
    expect(summarizeHubRuns([run("2026-12-10T15:59:59Z", "completed", 1)], now).runs24h).toBe(0);
  });
});

describe("summarizeHubRuns hours", () => {
  it("buckets the last 24 hours into hourly squares, oldest first, with the current hour last", () => {
    const s = summarizeHubRuns([
      run("2026-12-11T14:59:00Z", "completed", 0.1),
      run("2026-12-11T15:00:00Z", "failed", 0.1),
      run("2026-12-11T15:00:30Z", "completed", 0.1),
      run("2026-12-10T16:10:00Z", "completed", 0.1),
      run("2026-12-10T15:59:00Z", "completed", 0.1),
    ], now);
    expect(s.hours).toHaveLength(24);
    expect(s.hours[23]).toEqual({ start: Date.parse("2026-12-11T15:00:00Z"), runs: 2, failed: 1 });
    expect(s.hours[22]).toMatchObject({ runs: 1, failed: 0 });
    expect(s.hours[0]).toMatchObject({ start: Date.parse("2026-12-10T16:00:00Z"), runs: 1 });
    expect(s).toMatchObject({ runs24h: 4, failed24h: 1 });
  });

  it("keeps an older run as last activity without counting it", () => {
    const s = summarizeHubRuns([run("2026-10-02T09:00:00Z", "failed", 4)], now);
    expect(s).toMatchObject({ runs24h: 0, failed24h: 0, monthCost: 0, lastActivityAt: "2026-10-02T09:00:00Z" });
  });

  it("keeps last month's runs out of this month's spend", () => {
    const s = summarizeHubRuns([run("2026-11-30T23:00:00Z", "completed", 3)], Date.parse("2026-12-01T01:00:00Z"));
    expect(s).toMatchObject({ runs24h: 1, cost24h: 3, monthCost: 0 });
  });
});

describe("summarizeHubRuns details", () => {
  it("adds the day before, typical run time, this month's spans, top models and environments", () => {
    const s = summarizeHubRuns([
      run("2026-12-11T10:00:00Z", "completed", 0.1, { finishedAt: "2026-12-11T10:00:02Z", spanCount: 5, primaryModel: "gpt-4o-mini", environment: "production" }),
      run("2026-12-11T11:00:00Z", "failed", 0.1, { finishedAt: "2026-12-11T11:00:08Z", spanCount: 3, primaryModel: "gpt-4o-mini", environment: "production" }),
      run("2026-12-11T12:00:00Z", "completed", 0.1, { finishedAt: "2026-12-11T12:00:04Z", spanCount: 2, primaryModel: "claude-sonnet-4-5", environment: "dev" }),
      run("2026-12-11T13:00:00Z", "running", 0.1, { spanCount: 1 }),
      run("2026-12-10T09:00:00Z", "completed", 0.1, { spanCount: 4, primaryModel: "gpt-4o-mini" }),
      run("2026-12-10T08:00:00Z", "completed", 0.1, { spanCount: 9, testTrace: true }),
    ], now);
    expect(s).toMatchObject({ runs24h: 4, prevRuns24h: 1, medianMs24h: 4000, monthSpans: 15 });
    expect(s.models).toEqual([{ name: "gpt-4o-mini", runs: 3 }, { name: "claude-sonnet-4-5", runs: 1 }]);
    expect(s.environments).toEqual(["production", "dev"]);
  });

  it("has no typical run time when no run in the last day finished", () => {
    expect(summarizeHubRuns([run("2026-12-11T10:00:00Z", "running", 0)], now).medianMs24h).toBeNull();
  });
});

describe("resumeProjectId", () => {
  it("returns the stored project only while the account still has it", () => {
    expect(resumeProjectId(["a", "b"], "b")).toBe("b");
    expect(resumeProjectId(["a"], "gone")).toBeNull();
    expect(resumeProjectId(["a"], null)).toBeNull();
  });
});

describe("sortHubProjects", () => {
  const projects = [{ _id: "a", name: "research-bot" }, { _id: "b", name: "support-agent" }, { _id: "c", name: "staging" }];
  const summary = (failed24h: number, lastActivityAt: string | null): HubProjectSummary =>
    ({ runs24h: 0, cost24h: 0, failed24h, monthCost: 0, lastActivityAt, hours: [], prevRuns24h: 0, medianMs24h: null, monthSpans: 0, models: [], environments: [] });
  const summaries = new Map([["a", summary(0, "2026-12-11T10:00:00Z")], ["b", summary(6, "2026-12-11T14:00:00Z")], ["c", summary(1, null)]]);
  const names = (sort: "active" | "name" | "failed", query = "") => sortHubProjects(projects, query, sort, summaries).map((p) => p.name);

  it("orders by last activity, failures or name", () => {
    expect(names("active")).toEqual(["support-agent", "research-bot", "staging"]);
    expect(names("failed")).toEqual(["support-agent", "staging", "research-bot"]);
    expect(names("name")).toEqual(["research-bot", "staging", "support-agent"]);
  });

  it("keeps only names containing the search, ignoring case", () => {
    expect(names("name", "  S")).toEqual(["research-bot", "staging", "support-agent"]);
    expect(names("name", "AGENT")).toEqual(["support-agent"]);
  });
});
