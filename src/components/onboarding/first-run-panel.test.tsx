import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FirstRunPanel, hintFor } from "./first-run-panel";

type Run = Parameters<typeof FirstRunPanel>[0]["run"];

const render = (run: Run, failure?: Parameters<typeof FirstRunPanel>[0]["failure"]) =>
  renderToStaticMarkup(createElement(FirstRunPanel, { projectName: "demo", projectId: "p1", keyDisplay: "uncoil_sk_live_...abcd", elapsed: 42, run, failure, probeState: "idle" }));

const baseRun = { runId: "run_1", spanCount: 4, totalCostUsd: 0.01, primaryModel: "gpt-4o" };

describe("FirstRunPanel", () => {
  it("says what broke in which step, links to that step, and offers no alert", () => {
    const html = render({ ...baseRun, runId: "run/1", status: "failed" }, { stepId: "s 5", step: "issue_refund", errorType: "ApiError", message: "order_id is required" });
    expect(html).toContain("Your agent broke in issue_refund");
    expect(html).toContain("order_id is required");
    expect(html).toContain('href="/dashboard/p1/tracing?trace=run%2F1&amp;step=s%205"');
    expect(html).not.toContain("/alerts");
    expect(html).not.toContain("Pro");
  });

  it("still opens the failed run while the error loads or when it cannot be found", () => {
    for (const [failure, text] of [[undefined, "Finding the step that broke"], [null, "could not be loaded"]] as const) {
      const html = render({ ...baseRun, status: "failed" }, failure);
      expect(html).toContain(text);
      expect(html).toContain('href="/dashboard/p1/tracing?trace=run_1"');
    }
  });

  it("keeps the received copy for a run that did not fail", () => {
    const html = render({ ...baseRun, status: "completed" });
    expect(html).toContain("First run received.");
    expect(html).not.toContain("Your agent failed");
  });

  it("gives no hints about code or .env files while a phone agent is connected", () => {
    const waiting = (voice: boolean) => renderToStaticMarkup(createElement(FirstRunPanel, { projectName: "demo", projectId: "p1", keyDisplay: "k", elapsed: 90, run: null, probeState: "accepted", voice }));
    expect(waiting(false)).toContain(".env");
    expect(waiting(true)).not.toMatch(/\.env|test span|Run your agent/);
    expect(waiting(true)).toContain("01:30");
  });

  it("shows no waiting time when the run was already there", () => {
    const panel = (elapsed: number) => renderToStaticMarkup(createElement(FirstRunPanel, { projectName: "demo", projectId: "p1", keyDisplay: "k", elapsed, run: { ...baseRun, status: "completed" }, probeState: "idle" }));
    expect(panel(4)).toContain("found in 00:04");
    expect(panel(0)).not.toContain("00:00");
  });

  it("suggests a cost alert for the same project, marked as Pro with a 7-day trial", () => {
    const html = render({ ...baseRun, status: "completed" });
    expect(html).toContain('href="/dashboard/p1/alerts"');
    expect(html).toContain("Pro");
    expect(html).toContain("7-day free trial");
  });

  it("does not suggest alerts while still waiting", () => {
    expect(render(null)).not.toContain("/alerts");
  });

  it("names setup causes and links troubleshooting only when the connection test failed", () => {
    expect(hintFor(5, "failed")).toContain("region");
    expect(hintFor(90, "accepted")).toContain(".env");
    expect(hintFor(5, "idle")).toBeNull();
    const html = renderToStaticMarkup(createElement(FirstRunPanel, { projectName: "demo", projectId: "p1", keyDisplay: "k", elapsed: 5, run: null, probeState: "failed" }));
    expect(html).toContain('href="/docs/troubleshooting"');
  });

  it("after a passing test span, tells people the SDK reads .env only from the folder the agent starts in", () => {
    const html = renderToStaticMarkup(createElement(FirstRunPanel, { projectName: "demo", projectId: "p1", keyDisplay: "k", elapsed: 90, run: null, probeState: "accepted" }));
    expect(html).toContain("from the folder that holds your .env file");
    expect(html).toContain("UNCOIL_API_KEY");
  });
});
