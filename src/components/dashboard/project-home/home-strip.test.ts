import { describe, expect, it } from "vitest";
import { buildTiles, feedTag, latestVersions, runsChange, spendChange, topFailures } from "./home-strip";
import type { FeedGroup, FeedItem } from "./home-feed";

const stats = { traces: 1108, errors: 22, totalCostUsd: 36.56, p95DurationMs: 8400, runningTraces: 2 };

describe("home strip", () => {
  it("compares the last day with the one before, and says so plainly when there is nothing to compare", () => {
    expect(runsChange(1108, 1045)).toBe("+6% vs yesterday");
    expect(runsChange(90, 100)).toBe("-10% vs yesterday");
    expect(runsChange(5, 0)).toBe("none yesterday");
    expect(spendChange(36.56, 32.46)).toMatch(/^up \$4\.1/);
    expect(spendChange(1, 1)).toBe("same as yesterday");
  });

  it("links every number to the page that explains it and marks only failures as bad", () => {
    const tiles = buildTiles({ projectId: "p1", stats, previous: { traces: 1045, costUsd: 32.46 }, openProblems: 3, newProblems: 1, lastRun: "15s ago" });
    expect(tiles.map((t) => t.page)).toEqual(["Tracing", "Tracing", "Costs", "Tracing", "Tracing", "Tracing"]);
    expect(tiles[1]).toMatchObject({ value: "22", note: "2% of runs", bad: true });
    expect(tiles[1].href).toContain("failedOnly=1");
    // The number counts error groups over a week, so it opens that list, with every environment counted.
    expect(tiles[4]).toMatchObject({ href: "/dashboard/p1/tracing?panel=errors&environment=all&range=7d", note: "1 new since you left" });
    expect(tiles[2].href).toBe("/dashboard/p1/costs?range=24h");
    expect(tiles[0].bad).toBeUndefined();
    // A project without runs gets the page that explains how to send the first one.
    const quiet = buildTiles({ projectId: "p1", stats: { ...stats, traces: 0 }, previous: null, openProblems: 0, newProblems: 0, lastRun: "never" });
    expect(quiet[2].href).toBe("/dashboard/p1/costs");
  });

  it("says there may be more open problems when the list it counted was full", () => {
    const tiles = buildTiles({ projectId: "p1", stats, previous: null, openProblems: 20, openCapped: true, newProblems: 0, lastRun: "1m ago" });
    expect(tiles[4].value).toBe("20+");
  });

  it("does not compare a first visit, or spend, with a day that has no runs", () => {
    const tiles = buildTiles({ projectId: "p1", stats: { ...stats, traces: 2, totalCostUsd: 0.00028 }, previous: { traces: 0, costUsd: 0 }, openProblems: 1, newProblems: 1, firstVisit: true, lastRun: "1m ago" });
    expect(tiles[2].note).toBe("none yesterday");
    expect(tiles[4]).toMatchObject({ note: "in the last 7 days", bad: true });
  });

  it("does not invent a speed for a project with no runs", () => {
    const tiles = buildTiles({ projectId: "p1", stats: { ...stats, traces: 0, errors: 0 }, previous: null, openProblems: 0, newProblems: 0, lastRun: "never" });
    expect(tiles[3].value).toBe("–");
    expect(tiles[1].bad).toBe(false);
  });

  it("tags each change by its kind", () => {
    const item = (id: string, title = "") => ({ id, title }) as FeedItem;
    expect([item("new:a"), item("back:a"), item("fixed:a"), item("older"), item("prompt:x:1"), item("alert:cost_exceeded", "Cost spike"), item("alert:duration_exceeded", "Slow run")].map(feedTag))
      .toEqual(["NEW", "BACK", "FIXED", "STILL", "PROMPT", "COST", "SLOW"]);
  });

  it("lists open failures with the most runs first and skips fixed ones", () => {
    const g = (id: string, traces: number, resolved = false) => ({ id, traces, resolved }) as FeedGroup;
    expect(topFailures([g("a", 3), g("b", 14), g("c", 99, true), g("d", 5)]).map((x) => x.id)).toEqual(["b", "d", "a"]);
  });

  it("shows each agent's newest prompt version", () => {
    const v = (number: number, successRate: number) => ({ id: `v${number}`, number, successRate, avgCostUsd: 0.03 });
    const out = latestVersions([{ agent: "support", totalVersions: 2, versions: [v(6, 0.99), v(7, 0.9)] }] as never);
    expect(out).toEqual([{ agent: "support", number: 7, successRate: 0.9, avgCostUsd: 0.03, id: "v7" }]);
  });
});
