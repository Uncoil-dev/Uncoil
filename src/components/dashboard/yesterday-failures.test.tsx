import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dailyFailureDigest, dailyWindows, summarizeDay } from "@/lib/daily-failures";
import { YesterdayFailuresView } from "./yesterday-failures";

const window = dailyWindows(Date.parse("2026-12-09T08:00:00Z"));
const group = (id: string, count: number, users: number) => ({
  id, tool: "issue_refund", errorType: "ToolTimeout", message: `issue_refund timed out ${id}`, sample: "", count, traces: count, users,
});
const render = (digest: Parameters<typeof YesterdayFailuresView>[0]["digest"]) =>
  renderToStaticMarkup(createElement(YesterdayFailuresView, { projectId: "p1", digest }));

describe("YesterdayFailuresView", () => {
  it("names who each problem hit, how it moved and the likely fix, linking to its traces", () => {
    const digest = dailyFailureDigest([group("aaaa", 40, 13), group("bbbb", 5, 2), group("cccc", 4, 1), group("dddd", 3, 1)], [group("aaaa", 10, 4)], { day: window.day, ...window.yesterday });
    const html = render(digest);
    expect(html).toContain("2026-12-08 (UTC)");
    expect(html).toContain("13 users hit · 40 errors");
    expect(html).toContain("Up from 10");
    expect(html).toContain(">New<");
    expect(html).toContain("Likely fix");
    expect(html).toContain(`/dashboard/p1/tracing?from=${window.yesterday.fromMs}&amp;to=${window.yesterday.toMs}&amp;failedOnly=1&amp;errorGroup=aaaa`);
    expect(html).toContain(`&amp;failedOnly=1&amp;panel=errors"`);
    expect(html).toContain("All 4 error groups from yesterday");
  });

  it("leads with runs, failure rate and cost against the day before, and calls an empty day quiet", () => {
    const base = { day: window.day, ...window.yesterday };
    const busy = render(dailyFailureDigest([], [], base, 3, summarizeDay({ traces: 200, errors: 20, totalCostUsd: 15 }, { traces: 100, errors: 5, totalCostUsd: 10 })));
    expect(busy).toContain("Daily briefing");
    expect(busy).toContain(">10%<");
    expect(busy).toContain("Up 100%");
    expect(busy).toContain(">$15<");
    expect(render(dailyFailureDigest([], [], base, 3, summarizeDay({ traces: 0, errors: 0, totalCostUsd: 0 }, { traces: 9, errors: 0, totalCostUsd: 1 })))).toContain("Quiet day: no runs yesterday.");
  });

  it("says so on a clear day and when the data can't load", () => {
    expect(render(dailyFailureDigest([], [], { day: window.day, ...window.yesterday }))).toContain("No open failures yesterday.");
    expect(render(null)).toContain("unavailable right now");
  });
});
