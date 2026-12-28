import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FirstRun, type ArrivedRun } from "./first-run";

const base: ArrivedRun = { runId: "run/1", status: "completed", spanCount: 4, totalCostUsd: 0.0042, primaryModel: "gpt-4o", startedAt: "2026-12-28T10:00:00.000Z", finishedAt: "2026-12-28T10:00:02.500Z" };
type Details = Parameters<typeof FirstRun>[0]["details"];
const render = (run: Partial<ArrivedRun> = {}, details: Partial<Details> = {}) =>
  renderToStaticMarkup(createElement(FirstRun, { projectId: "p1", run: { ...base, ...run }, details: { steps: undefined, failure: undefined, ...details } }));

describe("a run that worked", () => {
  it("shows what it did and links to it", () => {
    const html = render();
    expect(html).toContain("Your first run is in");
    expect(html).toContain("2.50 s");
    expect(html).toContain("$0.0042");
    expect(html).toContain("gpt-4o");
    expect(html).toContain('href="/dashboard/p1/runs/run%2F1"');
    expect(html).toContain('href="/dashboard/p1/alerts"');
  });

  it("does not show a price for steps without one, or a time for a run still going", () => {
    expect(render({ totalCostUsd: 0, unknownCostSteps: 2 })).toContain("cost unknown");
    expect(render({ status: "running", finishedAt: undefined })).toContain("running");
  });
});

describe("a run that failed", () => {
  it("names the step and the error, opens that step, and offers no alert", () => {
    const html = render({ status: "failed" }, { failure: { stepId: "s 5", step: "issue_refund", errorType: "ApiError", message: "order_id is required" } });
    expect(html).toContain("Your agent broke in issue_refund");
    expect(html).toContain("order_id is required");
    expect(html).toContain('href="/dashboard/p1/tracing?trace=run%2F1&amp;step=s%205"');
    expect(html).not.toContain("/alerts");
  });

  it("still opens the run while the error loads or when it cannot be found", () => {
    for (const [failure, text] of [[undefined, "Finding the step that broke"], [null, "could not be loaded"]] as const) {
      const html = render({ status: "failed" }, { failure });
      expect(html).toContain(text);
      expect(html).toContain('href="/dashboard/p1/tracing?trace=run%2F1"');
    }
  });
});
