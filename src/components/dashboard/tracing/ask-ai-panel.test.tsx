import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AskAiPanel } from "./ask-ai-panel";

vi.mock("./feedback", () => ({
  useFeedback: () => ({ failedChecks: { runA: "quality" }, value: () => undefined, rate: () => {}, failed: null }),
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
});
