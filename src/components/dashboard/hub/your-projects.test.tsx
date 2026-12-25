import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HubProjectSummary } from "@/lib/hub-summary";
import { lastRun, projectStatus, YourProjects } from "./your-projects";

const projects = [{ _id: "p1", name: "support-agent" }, { _id: "p2", name: "research-bot" }];
const start = Date.parse("2026-12-11T00:00:00Z");
const hours = Array.from({ length: 24 }, (_, i) => ({ start: start + i * 3_600_000, runs: i === 20 ? 14 : 0, failed: i === 20 ? 2 : 0 }));
const summary = (extra: Partial<HubProjectSummary>): HubProjectSummary =>
  ({ runs24h: 0, cost24h: 0, failed24h: 0, monthCost: 0, lastActivityAt: null, hours, prevRuns24h: 0, medianMs24h: null, monthSpans: 0, models: [], environments: [], ...extra });

describe("YourProjects", () => {
  it("links each project to its Home and each busy hour to that hour's runs", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, {
      projects,
      summaries: new Map([["p1", summary({ runs24h: 14, failed24h: 2, lastActivityAt: "2026-12-11T20:30:00Z" })], ["p2", summary({})]]),
      alerts: new Map([["p1", 2]]),
    }));
    expect(html).toContain('href="/dashboard/p1"');
    const from = start + 20 * 3_600_000;
    expect(html).toContain(`href="/dashboard/p1/tracing?from=${from}&amp;to=${from + 3_599_999}&amp;environment=all"`);
    expect(html).toContain("14 runs, 2 failed");
    expect(html).toContain("2 open alerts");
    expect(html).toContain('href="/dashboard/p2/quickstart"');
  });

  it("shows a placeholder, not zeros, while numbers load", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, { projects, summaries: undefined, alerts: undefined }));
    expect(html).not.toContain(">0<");
    expect(html).not.toContain("All good");
  });

  it("says when part of a project's spend is unknown", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, {
      projects, alerts: new Map(),
      summaries: new Map([["p1", summary({ runs24h: 2, cost24h: 0.5, unknownCost24h: 1 })], ["p2", summary({ runs24h: 1, unknownCost24h: 1 })]]),
    }));
    expect(html).toContain("$0.5000 + unknown");
    expect(html).toContain(">cost unknown<");
  });

  it("says the most urgent thing about each project", () => {
    const live = { lastActivityAt: "2026-12-11T20:30:00Z" };
    expect(projectStatus(undefined, 0)).toBeNull();
    expect(projectStatus(summary({ ...live, runs24h: 20, failed24h: 5 }), 7)).toEqual({ text: "5+ open alerts", bad: true });
    expect(projectStatus(summary({}), 0)).toEqual({ text: "Waiting for the first run", setup: true });
    expect(projectStatus(summary(live), 1, "refund_api 502")).toEqual({ text: "refund_api 502", bad: true });
    expect(projectStatus(summary(live), 3, "refund_api 502")?.text).toBe("refund_api 502 (+2 more)");
    expect(projectStatus(summary({ ...live, runs24h: 20, failed24h: 5 }), 0)).toEqual({ text: "25% of runs failed", bad: true });
    expect(projectStatus(summary({ ...live, runs24h: 1000, failed24h: 1 }), 0)?.text).toBe("1% of runs failed");
    expect(projectStatus(summary(live), 0)).toEqual({ text: "No runs in 24 hours" });
    expect(projectStatus(summary({ ...live, runs24h: 3 }), 0)).toEqual({ text: "All good" });
  });

  it("gives the last run as a date once it is more than a day old", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    expect(lastRun(null, now)).toBe("never");
    expect(lastRun("2026-12-09T12:00:00Z", now)).toBe("Dec 9");
  });
});
