import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FirstRunPanel, hintFor } from "./first-run-panel";

type Run = Parameters<typeof FirstRunPanel>[0]["run"];

const render = (run: Run) =>
  renderToStaticMarkup(createElement(FirstRunPanel, { projectName: "demo", projectId: "p1", keyDisplay: "uncoil_sk_live_...abcd", elapsed: 42, run, probeState: "idle" }));

const baseRun = { runId: "run_1", spanCount: 4, totalCostUsd: 0.01, primaryModel: "gpt-4o" };

describe("FirstRunPanel", () => {
  it("points to the failure when the first run failed, with the trace button first", () => {
    const html = render({ ...baseRun, status: "failed" });
    expect(html).toContain("Your agent failed. See where.");
    expect(html).not.toContain("First run received.");
    expect(html.indexOf("Open your trace")).toBeLessThan(html.indexOf("Go to dashboard"));
  });

  it("keeps the received copy for a run that did not fail", () => {
    const html = render({ ...baseRun, status: "completed" });
    expect(html).toContain("First run received.");
    expect(html).not.toContain("Your agent failed.");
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
