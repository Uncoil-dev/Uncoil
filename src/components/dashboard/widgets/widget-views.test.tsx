import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { WidgetMetric, WidgetView } from "../../../../convex/dashboardWidgetConfig";
import { CustomWidgetBody } from "./custom-widget";
import { HistoryDays, type Remote, type StatsData, type TracesData } from "./widget-data";
import { WidgetBody } from "./widget-views";

const stats: Remote<StatsData> = { state: "ready", data: { dailyCosts: [], modelCosts: [], toolCosts: [], userCosts: [] } };
const traces: Remote<TracesData> = { state: "loading" };
const render = (id: string) => renderToStaticMarkup(createElement(WidgetBody, { id, traces, stats, scores: undefined }));

describe("WidgetBody empty rankings", () => {
  it("says how model and tool calls get into the ranking widgets", () => {
    expect(render("cost_by_model")).toContain("No model calls in this period. They show up when your agent uses a wrapped client or records a model step.");
    expect(render("cost_by_tool")).toContain("No tool calls in this period. They show up when your agent records tool steps.");
  });
});

// Three daily periods with runs on the first and last only: the agent did not run on Dec 2.
const day = (date: string) => ({ bucket: `${date} 00:00:00`, traces: 2, errors: 1, costUsd: 4, tokens: 10, p50DurationMs: 100, p95DurationMs: 200 });
const range = { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 3, 12) };
const gappy: Remote<TracesData> = {
  state: "ready",
  data: { range, histogram: { bucketSeconds: 86_400, buckets: [day("2026-12-01"), day("2026-12-03")] }, stats: { traces: 4, errors: 2, p50DurationMs: 100, p95DurationMs: 200, totalCostUsd: 8, inputTokens: 10, outputTokens: 10 } },
};
const custom = (metric: WidgetMetric, view: WidgetView, keptDays: number | null = null, board = gappy) => renderToStaticMarkup(
  <HistoryDays.Provider value={keptDays}><CustomWidgetBody projectId="p" days={7} refresh={0} config={{ title: "t", metric, view }} board={board} /></HistoryDays.Provider>,
);
const count = (html: string, part: RegExp) => html.match(part)?.length ?? 0;

describe("charts over periods with no runs", () => {
  it("keeps the empty day on the time axis", () => {
    expect(custom("runs", "bars")).toContain("Dec 2");
    expect(custom("runs", "line")).toContain("Dec 2");
    expect(renderToStaticMarkup(<WidgetBody id="trace_volume" traces={gappy} stats={stats} scores={undefined} />)).toContain("Dec 2");
  });

  it("draws a count as zero and breaks the line for a rate or a time", () => {
    // One joined line through all three days for a count.
    expect(count(custom("runs", "line"), /<polyline points="[^"]+"[^>]*stroke="#F4D44D"/g)).toBe(1);
    expect(count(custom("runs", "line"), /<circle/g)).toBe(0);
    // Two separate single points, drawn as dots, and nothing joining them.
    for (const metric of ["failure_rate", "cost_per_run", "p50_time", "p95_time"] as const) {
      expect(count(custom(metric, "line"), /<circle/g)).toBe(2);
      expect(count(custom(metric, "line"), /<polyline points="[^"]*,[^"]* /g)).toBe(0);
    }
    // The small trend under a number has a stub for zero and nothing where there is no value.
    expect(custom("runs", "number")).toContain("height:4%");
    expect(custom("failure_rate", "number")).toContain("height:0");
  });

  it("does not draw zeros for days the plan no longer keeps", () => {
    const older: Remote<TracesData> = { ...gappy, data: { ...gappy.data, range: { from: Date.UTC(2026, 10, 29), to: range.to } } };
    expect(custom("runs", "bars", null, older)).toContain("Nov 29");
    // The older days stay on the axis but are blank: the line covers only the last three days.
    const line = custom("runs", "line", 2, older);
    expect(line).toContain("Nov 29");
    expect(line).toContain(">not kept</text>");
    expect(custom("runs", "bars", 2, older)).toContain(">not kept</text>");
    expect(custom("runs", "number", 2, older)).toContain("data-not-kept");
    expect(custom("runs", "bars", null, older)).not.toContain("not kept");
    expect(line.match(/<polyline points="([^"]+)"/)?.[1]?.split(" ")).toHaveLength(3);
  });

  it("lists days without spend on the daily cost chart, up to the time the numbers were read", () => {
    const spend = (date: string) => ({ day: date, totalCostUsd: 1, spanCount: 1 });
    const data: Remote<StatsData> = { state: "ready", data: { dailyCosts: [spend("2026-12-01"), spend("2026-12-03")], modelCosts: [], toolCosts: [], userCosts: [], meta: { updatedAt: Date.UTC(2026, 11, 4, 12) } } };
    const html = renderToStaticMarkup(<WidgetBody id="cost_daily" traces={traces} stats={data} scores={undefined} days={4} />);
    for (const label of ["Dec 1", "Dec 2", "Dec 3", "Dec 4"]) expect(html).toContain(label);
    expect(html).not.toContain("Dec 5");
  });

  it("uses fewer axis labels when they are long, so they do not run into each other", () => {
    // 84 two-hour periods on the default 520px width: six "Dec 15, 4 AM" labels would overlap.
    const week: Remote<TracesData> = { ...gappy, data: { ...gappy.data, range: { from: Date.UTC(2026, 11, 1), to: Date.UTC(2026, 11, 8) }, histogram: { bucketSeconds: 7200, buckets: [] } } };
    const labels = [...custom("runs", "bars", null, week).matchAll(/<text x="([\d.]+)" y="164"[^>]*>([^<]+)<\/text>/g)].map((m) => ({ x: Number(m[1]), text: m[2]! }));
    expect(labels.length).toBeGreaterThan(1);
    for (let i = 1; i < labels.length; i++) expect(labels[i]!.x - labels[i - 1]!.x).toBeGreaterThan(labels[i]!.text.length * 5.4);
  });
});
