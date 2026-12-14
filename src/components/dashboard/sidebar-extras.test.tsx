import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinishSetupView } from "./sidebar-extras";

const base = { projectId: "p1", tracingHref: "/dashboard/p1/tracing", alertsHref: "/dashboard/p1/alerts", onNavClick: () => {} };

describe("FinishSetupView", () => {
  it("points a project with no runs at the demo's failed runs and explains only the next step", () => {
    const html = renderToStaticMarkup(createElement(FinishSetupView, { ...base, hasKey: true, hasTrace: false, hasAlert: false }));
    expect(html).toContain('href="/demo/project/tracing?status=error"');
    expect(html).toContain("Every step, what it cost");
    expect(html).not.toContain("One prompt in Claude Code");
  });

  it("sends a project with runs to its own failed runs and its alerts page", () => {
    const html = renderToStaticMarkup(createElement(FinishSetupView, { ...base, hasKey: true, hasTrace: true, hasAlert: false }));
    expect(html).toContain('href="/dashboard/p1/tracing?status=error"');
    expect(html).toContain('href="/dashboard/p1/alerts"');
    expect(html).toContain("2/4");
  });
});
