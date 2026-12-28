// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SharedTraceView, type SharedSpan } from "./shared-trace-view";

const span = (over: Partial<SharedSpan>): SharedSpan => ({
  spanId: "s1", parentSpanId: "", spanType: "llm", label: "gpt-4o", input: "{}", output: "{}",
  latencyMs: 120, cost: "$0.0100", inputTokens: 1, outputTokens: 2, errorMessage: "", createdAt: "2026-01-01T00:00:00Z", ...over,
});
const run = { runId: "run_abc", status: "failed", spanCount: 2, totalCost: "$0.0200", startedAt: "2026-01-01T00:00:00Z", finishedAt: "2026-01-01T00:00:02Z", primaryModel: "gpt-4o" };

describe("shared trace view", () => {
  it("leads with the failure and offers one sign-up path", () => {
    const html = renderToStaticMarkup(createElement(SharedTraceView, { run, spans: [span({}), span({ spanId: "s2", spanType: "tool", label: "search", errorMessage: "timeout" })], unavailable: false }));
    expect(html).toContain("This agent run failed.");
    expect(html).toContain("Show failing step");
    expect(html).toContain("/cloud?next=/sign-up");
    expect(html).toContain("Made with Uncoil");
  });
});

it("reads a phone call as what was said", () => {
  const html = renderToStaticMarkup(createElement(SharedTraceView, { run, spans: [span({ spanType: "internal", label: "agent reply", spoken: [{ who: "Caller", text: "Tuesday at ten?" }, { who: "Agent", text: "You are booked." }] })], unavailable: false }));
  expect(html).toContain("Tuesday at ten?");
  expect(html).toContain("You are booked.");
  expect(html).not.toContain(">internal<");
});

it("leaves the cost out when the link hides it", () => {
  const html = renderToStaticMarkup(createElement(SharedTraceView, { run: { ...run, totalCost: "" }, spans: [span({ cost: "" })], unavailable: false }));
  expect(html).not.toContain("Total cost");
  expect(html).not.toContain("$");
});

it("counts a propagated failure once and opens its originating step", () => {
  const spans = [span({ spanType: "error" }), span({ spanId: "s2", parentSpanId: "s1", spanType: "tool", errorMessage: "timeout" })];
  const html = renderToStaticMarkup(createElement(SharedTraceView, { run, spans, unavailable: false }));
  expect(html).toContain("1 failed step: timeout");
});

it("keeps a failed tool visible when shared error text is hidden", () => {
  const spans = [span({ spanId: "tool", spanType: "tool", failed: true })];
  const html = renderToStaticMarkup(createElement(SharedTraceView, { run, spans, unavailable: false }));
  expect(html).toContain("1 failed step");
});

it("a failed run's page opens on the failing step and leaves out the numbers", () => {
  const failure = { stepId: "s2", title: [{ step: "s2", name: "search" }, " failed"], line: ["“timeout”."], calm: false, text: "prompt", request: "Find it" };
  const spans = [span({ cost: "$0.0000" }), span({ spanId: "s2", spanType: "tool", label: "search", errorMessage: "timeout", input: "the failing input" })];
  const html = renderToStaticMarkup(createElement(SharedTraceView, { run, spans, unavailable: false, failure, runName: "helper", expiresAt: null }));
  expect(html).toContain("the failing input");
  expect(html).toContain("helper, 2 steps, 2.0s");
  expect(html).toContain("Fix with Claude");
  expect(html).toContain("Private link<");
  expect(html).not.toMatch(/run_abc|\$0\.0000|Total cost|Copy link|Show failing step/);
});
