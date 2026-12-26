import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FailureRuns } from "./failure-runs";

const now = Date.parse("2026-12-20T12:00:00Z");
const run = { failureType: "tool_error", runId: "run/1", startedAt: "2026-12-20 11:00:00", status: "failed", endUserId: "acme & co", stepId: "step 1", evidence: "refund_order returned an error", costUsd: 0.01 };
const render = (runs: typeof run[], total = runs.length) => renderToStaticMarkup(createElement(FailureRuns, { projectId: "p1", name: "Tool returned an error", total, runs, now })).replaceAll("&amp;", "&");

describe("FailureRuns", () => {
  it("opens the run at the failing step, in every environment, and the customer it happened to", () => {
    const html = render([run], 40);
    expect(html).toContain('href="/dashboard/p1/tracing?trace=run%2F1&step=step+1&range=90d&environment=all"');
    expect(html).toContain('href="/dashboard/p1/users?id=acme+%26+co&range=90d"');
    expect(html).toContain("refund_order returned an error");
    expect(html).toContain("Newest 1 of 40 runs");
  });

  it("says when no user id was sent and links no step when none shows the failure", () => {
    const html = render([{ ...run, endUserId: "", stepId: "", status: "recovered" }]);
    expect(html).toContain("not sent");
    expect(html).toContain("(recovered)");
    expect(html).not.toContain("/users");
    expect(html).not.toContain("step=");
  });
});
