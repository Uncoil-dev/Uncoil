import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { awayShare, chartPosition, DayChart, LatestRuns, versionPins } from "./day-chart";

const H = 3_600_000;
const start = 1_700_000_000_000;

describe("day chart", () => {
  it("places a time across the 24 hours and drops times outside them", () => {
    expect(chartPosition(start, start)).toBe(0);
    expect(chartPosition(start + 12 * H, start)).toBe(0.5);
    expect(chartPosition(start - 1, start)).toBeNull();
    expect(chartPosition(start + 24 * H, start)).toBe(1);
    expect(chartPosition(start + 25 * H, start)).toBeNull();
  });

  it("shades the whole day for a visit older than the window and nothing without a visit", () => {
    expect(awayShare(start - 30 * H, start)).toBe(0);
    expect(awayShare(start + 18 * H, start)).toBe(0.75);
    expect(awayShare(null, start)).toBeNull();
  });

  it("pins only prompt changes that went out inside the window, never an agent's first version", () => {
    const v = (number: number, at: number) => ({ id: `v${number}`, number, startedAt: new Date(at).toISOString() });
    const pins = versionPins([{ agent: "support", totalVersions: 3, versions: [v(1, start + H), v(6, start - 5 * H), v(7, start + 20 * H)] }] as never, start, start + 24 * H);
    expect(pins).toEqual([{ at: start + 20 * H, label: "support v7" }]);
  });
});

it("opens every environment's runs for an hour, because the bar counts them all", () => {
  const html = renderToStaticMarkup(createElement(DayChart, { hours: [{ start, runs: 4, failed: 1 }], windowStart: start, since: null, pins: [], base: "/dashboard/p1" }));
  expect(html).toContain(`href="/dashboard/p1/tracing?from=${start}&amp;to=${start + H - 1}&amp;environment=all"`);
});

it("calls a finished run with a failed step what the run list calls it, not failed", () => {
  const row = { runId: "r1", traceName: "shop", startedAt: "2026-01-01T00:00:00Z", durationMs: 1, totalCostUsd: 0, errorCount: 1 };
  const html = (extra: object) => renderToStaticMarkup(createElement(LatestRuns, { rows: [{ ...row, ...extra }], projectId: "p1", now: Date.parse(row.startedAt) }));
  expect(html({ recovered: 1 })).toContain(">1 failed step<");
  expect(html({})).toContain(">failed<");
});
