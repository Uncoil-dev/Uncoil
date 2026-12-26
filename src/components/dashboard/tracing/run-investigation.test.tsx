// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const useQuery = vi.hoisted(() => vi.fn<(...args: unknown[]) => unknown>(() => undefined));
vi.mock("convex/react", async (orig) => ({ ...(await orig<object>()), useMutation: () => async () => {}, useQuery }));
import { investigateRun } from "@/lib/run-investigation";
import { mayNeedInvestigation, RunInvestigationBox, RunInvestigationPanel } from "./run-investigation";

describe("RunInvestigationPanel gate", () => {
  beforeEach(() => useQuery.mockClear());
  const render = (summary: object) => renderToStaticMarkup(createElement(RunInvestigationPanel, { projectId: "p1", runId: "r1", summary: summary as never, spans: [] }));

  it("asks for nothing on a run marked ok with no errors", () => {
    expect(render({ errorCount: 0, ok: true })).toBe("");
    expect(render({ errorCount: 0, status: "completed" })).toBe("");
    expect(useQuery).not.toHaveBeenCalled();
  });

  it("subscribes when the run has errors, a failed status or is not marked ok", () => {
    for (const summary of [{ errorCount: 2 }, { errorCount: 0, status: "failed" }, { errorCount: 0 }, { errorCount: 0, ok: false }]) {
      useQuery.mockClear();
      render(summary);
      expect(useQuery).toHaveBeenCalled();
    }
    expect(mayNeedInvestigation({ errorCount: 0, ok: true })).toBe(false);
  });

  const withFeedback = (feedback: object) => renderToStaticMarkup(createElement(RunInvestigationPanel, {
    projectId: "p1", runId: "r1", summary: { errorCount: 0, ok: true, status: "completed" } as never, spans: [], feedback: feedback as never,
  }));
  const none = { failedChecks: {}, allFailedChecks: {}, passedChecks: {}, checksIncomplete: {}, checksLoaded: true };

  it("shows a failed check on a completed ok run", () => {
    const html = withFeedback({ ...none, failedChecks: { r1: "answer_correct" }, allFailedChecks: { r1: ["answer_correct"] } });
    expect(html).toContain("Check failed");
    expect(html).toContain("answer_correct");
    expect(useQuery).toHaveBeenCalled();
  });

  it("gives no verdict on a run that is still going, although it is stored as failed", () => {
    useQuery.mockReturnValue({ status: "failed", errorCount: 1 });
    expect(render({ errorCount: 1, recovered: 0, running: 0 })).not.toBe("");
    expect(render({ errorCount: 1, recovered: 0, running: 1 })).toBe("");
    useQuery.mockReturnValue(undefined);
  });

  it("renders nothing and skips the stored-run query for a completed ok run with no failed check", () => {
    useQuery.mockClear();
    expect(withFeedback({ ...none, passedChecks: { r1: ["answer_correct"] } })).toBe("");
    expect(useQuery).not.toHaveBeenCalled();
  });
});

describe("RunInvestigationBox", () => {
  it("uses a heading for the panel title above the section headings", () => {
    const investigation = investigateRun({ summary: { runId: "run_1", errorCount: 1 }, spans: [], checks: { failed: ["grounded"], passed: [] } })!;
    const html = renderToStaticMarkup(createElement(RunInvestigationBox, { investigation }));
    expect(html).toMatch(/<h3 [^>]*>Check failed<\/h3>/);
    expect(html).toContain("<h4 ");
    expect(html.indexOf("<h3 ")).toBeLessThan(html.indexOf("<h4 "));
    expect(html).toMatch(/<span role="status" aria-live="polite"[^>]*><\/span>/);
  });

  it("shows every section the copy prompt holds, with a phone-sized copy button", () => {
    const investigation = investigateRun({ summary: { runId: "run_1", errorCount: 1 }, spans: [], checks: { failed: ["grounded"], passed: [] } })!;
    const html = renderToStaticMarkup(createElement(RunInvestigationBox, { investigation }));
    expect(html).toContain('aria-label="Run investigation"');
    for (const section of investigation.sections) {
      expect(html).toContain(section.title);
      for (const item of section.items) expect(html).toContain(item.replace(/"/g, "&quot;").replace(/'/g, "&#x27;"));
    }
    expect(html).toMatch(/<button [^>]*max-sm:h-10[^>]*>Copy investigation prompt<\/button>/);
    expect(html).not.toContain("—");
  });

  it("renders no credential from a check name or a tool name", () => {
    const token = `ghp_${"7".repeat(24)}ABCDEF`;
    const spans = ["a", "b", "c"].map((id, i) => ({
      spanId: id, spanType: "tool", createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), toolName: `lookup_${token}`, input: '{"q":1}', output: '{"r":1}',
    }));
    const investigation = investigateRun({ summary: { runId: "run_1", errorCount: 1 }, spans, checks: { failed: [`grounded ${token}`], passed: [] } })!;
    const html = renderToStaticMarkup(createElement(RunInvestigationBox, { investigation }));
    expect(html).toContain("called lookup_");
    expect(html).not.toContain("ghp_");
    expect(investigation.prompt).not.toContain("ghp_");
  });

  it("renders every failed check and hands them all to the copied prompt", () => {
    const investigation = investigateRun({ summary: { runId: "run_1", errorCount: 0, status: "completed" }, spans: [], checks: { failed: ["accuracy", "tone"], passed: ["format"], incomplete: true } })!;
    const html = renderToStaticMarkup(createElement(RunInvestigationBox, { investigation }));
    for (const text of [html, investigation.prompt]) {
      expect(text).toContain("accuracy");
      expect(text).toContain("tone");
      expect(text).toContain("format");
      expect(text).toContain("Older check results were not read, so more checks may have failed.");
    }
  });

  it("titles a completed run with a failed check by its check, not as a failed run", () => {
    const investigation = investigateRun({ summary: { runId: "run_1", errorCount: 0, status: "completed" }, spans: [], checks: { failed: ["refund amount"], passed: [] } })!;
    const html = renderToStaticMarkup(createElement(RunInvestigationBox, { investigation }));
    expect(html).toContain("Check failed");
    expect(html).not.toContain("Run failed without a step error");
    expect(html).toContain("Execution completed.");
    expect(html).toContain("refund amount");
  });
});
