import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlertBellItem } from "./alert-bell-item";

const render = (runId: string, type = "run_failed") =>
  renderToStaticMarkup(createElement(AlertBellItem, {
    projectId: "p1",
    alert: { runId, type, triggeredAt: "2026-11-30T12:00:00.000Z", message: "Something broke" },
    onOpen: () => {},
  }));

describe("AlertBellItem", () => {
  it("opens a run alert's trace in Tracing", () => {
    expect(render("run_abc")).toContain('href="/dashboard/p1/tracing?trace=run_abc"');
  });

  it("opens Tracing over the alert window for rule and budget alerts instead of a missing run", () => {
    for (const runId of ["rule:r1:1764500000000", "budget:b1:2026-11:80"]) {
      const html = render(runId, "cost_usd");
      expect(html).not.toContain("/runs/");
      expect(html).toMatch(/href="\/dashboard\/p1\/tracing\?from=\d+&amp;to=\d+"/);
    }
  });
});
