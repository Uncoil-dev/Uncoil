import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseChangeWindow, type ChangeReport } from "@/lib/cost-change";
import { CostChangeView } from "./cost-change-panel";

const changed: ChangeReport = {
  status: "changed", costPerRunBefore: 0.1, costPerRunAfter: 0.25, costPerRunChange: 1.5, latencyChange: 0.8,
  findings: [
    { kind: "model-switch", confidence: "measured", title: "gpt-6 started handling calls", detail: "500 calls.", usdPerRun: 0.15, estimated: false },
    { kind: "tool-latency", confidence: "measured", title: "`search` got slower", detail: "p95 up.", usdPerRun: null, estimated: false },
  ],
};
const render = (report: ChangeReport | null) => renderToStaticMarkup(createElement(CostChangeView, { report }));

describe("CostChangeView", () => {
  it("shows each finding with its confidence and priced change", () => {
    const html = render(changed);
    expect(html).toContain("gpt-6 started handling calls");
    expect(html).toContain("+$0.1500 per run");
    expect(html).toContain("measured");
    expect(html).toContain("+150%");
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
