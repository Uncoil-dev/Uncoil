import { describe, expect, it } from "vitest";
import { buildLaunchPlan, spendDetail } from "./overview-metrics";

describe("spendDetail", () => {
  it("names the window the spend covers instead of claiming a saving", () => {
    expect(spendDetail(30, false)).toBe("Last 30 days");
    expect(spendDetail(7, false)).not.toMatch(/save/i);
  });

  it("says when the figure comes from the saved summary", () => {
    expect(spendDetail(30, true)).toBe("Saved summary");
  });
});

describe("buildLaunchPlan", () => {
  it("links evaluation and alert items straight to their pages", () => {
    const plan = buildLaunchPlan("p1", {
      hasRuns: false,
      hasSpend: false,
      hasEvaluation: false,
      hasAlerts: false,
      tracingHref: "/dashboard/p1/tracing",
    });
    const hrefs = Object.fromEntries(plan.map((item) => [item.label, item.href]));
    expect(hrefs["Add an evaluation"]).toBe("/dashboard/p1/evaluators");
    expect(hrefs["Set alert coverage"]).toBe("/dashboard/p1/alerts");
  });
});
