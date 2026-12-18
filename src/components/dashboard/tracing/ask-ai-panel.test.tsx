import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AskAiPanel } from "./ask-ai-panel";

vi.mock("./feedback", () => ({
  useFeedback: () => ({ failedChecks: { runA: "quality" }, passedChecks: { runC: ["policy"] }, value: () => undefined, rate: () => {}, failed: null }),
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
    expect(render("runB")).toContain("No quality check has scored it");
    expect(render("runB")).not.toContain("passed");
  });
});
