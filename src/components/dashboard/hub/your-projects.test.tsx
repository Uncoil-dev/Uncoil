import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HubProjectSummary } from "@/lib/hub-summary";
import { YourProjects } from "./your-projects";

const projects = [{ _id: "p1", name: "support-agent" }, { _id: "p2", name: "research-bot" }];
const start = Date.parse("2026-12-11T00:00:00Z");
const hours = Array.from({ length: 24 }, (_, i) => ({ start: start + i * 3_600_000, runs: i === 20 ? 14 : 0, failed: i === 20 ? 2 : 0 }));
const summary = (extra: Partial<HubProjectSummary>): HubProjectSummary =>
  ({ runs24h: 0, cost24h: 0, failed24h: 0, monthCost: 0, lastActivityAt: null, hours, ...extra });

describe("YourProjects", () => {
  it("links each card to its tracing page and each busy hour to that hour's runs", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, {
      projects,
      summaries: new Map([["p1", summary({ runs24h: 14, failed24h: 2, lastActivityAt: "2026-12-11T20:30:00Z" })], ["p2", summary({})]]),
      alerts: new Map([["p1", 2]]),
    }));
    expect(html).toContain('href="/dashboard/p1/tracing"');
    const from = start + 20 * 3_600_000;
    expect(html).toContain(`href="/dashboard/p1/tracing?from=${from}&amp;to=${from + 3_599_999}"`);
    expect(html).toContain("14 runs · 2 failed");
    expect(html).toContain("2 open alerts");
    expect(html).toContain('href="/dashboard/p2/quickstart"');
    expect(html).toContain('href="/onboarding/project"');
  });

  it("shows a placeholder, not zeros, while numbers load", () => {
    const html = renderToStaticMarkup(createElement(YourProjects, { projects, summaries: undefined, alerts: undefined }));
    expect(html).not.toContain(">0<");
    expect(html).not.toContain("All good");
  });
});
