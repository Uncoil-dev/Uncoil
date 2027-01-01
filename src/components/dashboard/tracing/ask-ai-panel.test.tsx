import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AskAiPanel } from "./ask-ai-panel";
import { StatusCell } from "./status-cell";
import { CHECK_QUESTION, quickAnswer, type AskSpan } from "@/lib/ask-ai";

vi.mock("convex/react", () => ({ useQuery: () => undefined, useMutation: () => async () => null }));
vi.mock("./feedback", () => ({
  useFeedback: () => ({ failedChecks: { runA: "quality" }, passedChecks: { runC: ["policy"] }, value: () => undefined, rate: () => {}, failed: null, checksLoaded: true }),
  failedChecksFor: (feedback: { failedChecks: Record<string, string>; allFailedChecks?: Record<string, string[]> }, runId: string) => {
    const all = feedback.allFailedChecks?.[runId];
    if (all?.length) return all;
    const one = feedback.failedChecks[runId];
    return one ? [one] : [];
  },
}));

describe("AskAiPanel", () => {
  const render = (runId: string) => renderToStaticMarkup(createElement(AskAiPanel, {
    projectId: "project", runId, spans: [], onSelectStep: () => {},
  }));
  it("shows the failed check question only for its run", () => {
    expect(render("runA")).toContain("Why did the quality check fail?");
    expect(render("runB")).not.toContain("Why did the quality check fail?");
    expect(render("runB")).toContain("What went wrong in this trace?");
  });
  it("tells a failed check, a passed check and an unscored run apart", () => {
    expect(render("runA")).toContain("returned false");
    expect(render("runC")).toContain("Quality checks passed on this run (policy)");
    expect(render("runC")).not.toContain("returned false");
    expect(render("runB")).toContain("No pass or fail check has scored it");
    expect(render("runB")).not.toContain("passed");
  });

  // Completed run whose answer contradicts the knowledge-base result: nothing errored, only a recorded check can say it is wrong.
  const wrong: AskSpan[] = [
    { spanId: "docs", spanType: "tool", toolName: "search_docs", output: "Refund policy (2019): refunds within 30 days.", createdAt: "2026-01-01T10:00:01Z" },
    { spanId: "reply", spanType: "llm", output: "You can get a refund within 90 days.", createdAt: "2026-01-01T10:00:02Z" },
  ];
  it("flags a completed but wrong run in the list, the panel and the answer when a check failed", () => {
    const row = { errorCount: 0 };
    expect(renderToStaticMarkup(createElement(StatusCell, { row, failedCheck: "policy" }))).toContain("check failed");
    expect(render("runA")).toContain("Why did the quality check fail?");
    const answer = quickAnswer(CHECK_QUESTION, wrong)!;
    expect(answer.stepIds).toEqual(["docs", "reply"]);
  });
  it("keeps an unscored completed run honest in the list, the panel and the answer", () => {
    const row = { errorCount: 0 };
    const cell = renderToStaticMarkup(createElement(StatusCell, { row }));
    expect(cell).not.toContain("check failed");
    expect(cell).toContain(">completed<");
    expect(cell).not.toContain(">ok<");
    expect(cell).toContain("unchecked");
    expect(render("runB")).not.toContain("Why did the quality check fail?");
    expect(quickAnswer("What went wrong in this trace?", wrong)!.answer).toMatch(/no step reported an execution error/i);
  });
  it("shows which checks passed for a scored run", () => {
    expect(renderToStaticMarkup(createElement(StatusCell, { row: { errorCount: 0 }, passedChecks: ["policy"] }))).toContain("Passed: policy.");
    expect(renderToStaticMarkup(createElement(StatusCell, { row: { errorCount: 0 }, passedChecks: ["policy"] }))).toContain(">checks passed<");
  });
  it("shows a loading mark, not unchecked, until check results arrive, and keeps execution errors first", () => {
    expect(renderToStaticMarkup(createElement(StatusCell, { row: { errorCount: 0 }, checksLoaded: false }))).toContain(">loading<");
    expect(renderToStaticMarkup(createElement(StatusCell, { row: { errorCount: 2 }, passedChecks: ["policy"], checksLoaded: false }))).toContain("2 errors");
  });
  describe("possible limit mismatch", () => {
    const run = (tool: string, reply: string): AskSpan[] => [
      { spanId: "docs", spanType: "tool", toolName: "search_docs", output: tool, createdAt: "2026-01-01T10:00:01Z" },
      { spanId: "reply", spanType: "llm", output: reply, createdAt: "2026-01-01T10:00:02Z" },
    ];
    const ask = (spans: AskSpan[]) => quickAnswer("What went wrong in this trace?", spans)!;
    it("suggests a hedged mismatch when the same rule is stated with different limits", () => {
      const out = ask(run("Return policy: items can be returned within 14 days of delivery.", "You can return your item within 90 days of delivery."));
      expect(out.answer).toContain("Possible wrong answer, not confirmed");
      expect(out.stepIds).toEqual(["docs", "reply"]);
    });
    it("abstains when the limits agree in different units, the rule has an exception, or the subjects differ", () => {
      expect(ask(run("Return policy: items can be returned within 14 days of delivery.", "You can return your item within 2 weeks of delivery.")).answer).not.toContain("mismatch");
      expect(ask(run("Return policy: items can be returned within 14 days of delivery, except for sale items.", "You can return your item within 90 days of delivery.")).answer).not.toContain("mismatch");
      expect(ask(run("Warranty covers defects for 14 days after purchase.", "Shipping takes 90 days to arrive.")).answer).not.toContain("mismatch");
    });
    it("abstains when the tool result gives two limits or the answer is undated", () => {
      expect(ask(run("Items can be returned within 14 days of delivery. Returned items refund within 30 days of delivery.", "You can return your item within 90 days of delivery.")).answer).not.toContain("mismatch");
      expect(ask(run("Items can be returned within 14 days.", "You can return it within 90 days.").map((span) => ({ ...span, createdAt: undefined }))).answer).not.toContain("mismatch");
    });
  });
});
