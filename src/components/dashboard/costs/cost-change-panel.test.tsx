import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseChangeWindow, type ChangeReport, type ContextGrowth } from "@/lib/cost-change";
import { CostChangePanel, CostChangeView } from "./cost-change-panel";

const changed: ChangeReport = {
  status: "changed", costPerRunBefore: 0.1, costPerRunAfter: 0.25, costPerRunChange: 1.5, latencyChange: 0.8,
  findings: [
    { kind: "model-switch", confidence: "measured", title: "gpt-6 started handling calls", detail: "500 calls.", usdPerRun: 0.15, estimated: false },
    { kind: "tool-latency", confidence: "measured", title: "`search` got slower", detail: "p95 up.", usdPerRun: null, estimated: false },
  ],
};
const render = (report: ChangeReport | null, context: ContextGrowth | null = null) => renderToStaticMarkup(createElement(CostChangeView, { report, context }));
const growth: ContextGrowth = { tokensPerTurn: 844, firstTurn: 13, lastTurn: 32, firstInput: 10876, lastInput: 26914, ratio: 2.47, fit: 0.99 };

describe("CostChangeView", () => {
  it("shows each finding with its confidence and priced change", () => {
    const html = render(changed);
    expect(html).toContain("gpt-6 started handling calls");
    expect(html).toContain("+$0.1500 per run");
    expect(html).toContain("measured");
    expect(html).toContain("+150%");
  });
  it("shows context growth even when the cost comparison found no change", () => {
    const html = render({ status: "no-change", costPerRunChange: 0, latencyChange: 0 }, growth);
    expect(html).toContain("grow with the session turn");
    expect(html).toContain("10,876 tokens at turn 13");
    expect(html).not.toContain("Cost per run");
  });
  it("renders no percentage for null or nonfinite changes, including after a JSON roundtrip", () => {
    const roundtrip = JSON.parse(JSON.stringify({ ...changed, costPerRunBefore: 0, costPerRunChange: Infinity, latencyChange: Infinity })) as ChangeReport;
    expect(JSON.stringify({ v: Infinity })).toBe('{"v":null}');
    const html = render(roundtrip);
    expect(html).toContain("Cost per run");
    expect(html).not.toContain("%");
    expect(html).not.toContain("Infinity");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("p95 time");
    const nan = render({ ...changed, costPerRunChange: NaN, latencyChange: -Infinity });
    expect(nan).not.toContain("%");
  });
  it("renders nothing when a cost rise has no finding to show", () => {
    expect(render({ ...changed, findings: [] })).toBe("");
  });
  it("renders nothing when nothing changed, data is thin or the fetch failed", () => {
    expect(render({ status: "no-change", costPerRunChange: 0, latencyChange: 0 })).toBe("");
    expect(render({ status: "insufficient-data", reason: "x" })).toBe("");
    expect(render(null)).toBe("");
  });
});

describe("parseChangeWindow", () => {
  it("accepts 1 hour to 31 days and rejects the rest", () => {
    expect(parseChangeWindow("0", String(7 * 86_400_000))).toEqual({ fromMs: 0, toMs: 7 * 86_400_000 });
    expect(parseChangeWindow("0", "60000")).toBeNull();
    expect(parseChangeWindow("0", String(40 * 86_400_000))).toBeNull();
    expect(parseChangeWindow(null, "1")).toBeNull();
    expect(parseChangeWindow("9", "1")).toBeNull();
  });
});

it("explains the comparison limit on a 90-day view and hides it on supported windows", () => {
  const panel = (days: number) => renderToStaticMarkup(createElement(CostChangePanel, { projectId: "p", from: 0, to: days * 86_400_000 }));
  expect(panel(90)).toContain("1 hour to 31 days");
  expect(panel(31)).toBe("");
});
