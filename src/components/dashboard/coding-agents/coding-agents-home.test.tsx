import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CodingAgentsView, tokenSlices } from "./coding-agents-home";
import type { CodingAgentSummary } from "@/lib/coding-agents";

const totals = { costUsd: 412.5, sessions: 38, turns: 610, people: 3, modelCalls: 2400, inputTokens: 1_000_000, outputTokens: 50_000,
  cacheReadTokens: 700_000, cacheWriteTokens: 100_000, toolCalls: 5200, toolErrors: 41, bigContextCalls: 300 };
const summary: CodingAgentSummary = {
  days: 30, totals, agents: [{ key: "claude-code", costUsd: 400, count: 30, detail: "" }], models: [], failingTools: [],
  sessions: [{ key: "5f1c9a2e-1111", costUsd: 61.2, count: 84, detail: "repo:shop-api" }], repos: [{ key: "repo:shop-api", costUsd: 230, count: 20, detail: "" }],
  tips: [{ id: "model", title: "Use Sonnet for small edits", detail: "x", savingUsd: 48 }],
};

describe("tokenSlices", () => {
  it("counts only uncached input as new input", () => {
    expect(tokenSlices(totals).map((slice) => [slice.label, slice.tokens])).toEqual([["New input", 200_000], ["Cache writes", 100_000], ["Cache reads", 700_000], ["Output", 50_000]]);
  });
});

describe("CodingAgentsView", () => {
  it("shows spend, tips and links each session and repo to the filtered Costs page", () => {
    const html = renderToStaticMarkup(createElement(CodingAgentsView, { data: summary, project: "/dashboard/p1" }));
    expect(html).toContain(">$413<");
    expect(html).toContain("Claude Code $400");
    expect(html).toContain("save ~$48.00");
    expect(html).toContain("/dashboard/p1/costs?range=30d&amp;by=session&amp;sessionId=5f1c9a2e-1111");
    expect(html).toContain("/dashboard/p1/costs?range=30d&amp;by=repo&amp;tag=repo%253Ashop-api");
  });

  it("points to setup when no coding agent has sent a turn", () => {
    const html = renderToStaticMarkup(createElement(CodingAgentsView, { data: { ...summary, totals: { ...totals, turns: 0 } }, project: "/dashboard/p1" }));
    expect(html).toContain("No coding agent sessions yet");
    expect(html).toContain("/docs/claude-code-observability");
  });
});
