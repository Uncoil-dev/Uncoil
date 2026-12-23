import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinishSetupView, markFailedRunSeen } from "./sidebar-extras";

const base = { projectId: "p1", tracingHref: "/dashboard/p1/tracing", alertsHref: "/dashboard/p1/alerts", onNavClick: () => {} };

describe("FinishSetupView", () => {
  it("leaves connecting open until the agent has sent something, points at the demo's failed runs and explains only the next step", () => {
    const html = renderToStaticMarkup(createElement(FinishSetupView, { ...base, hasTrace: false, hasAlert: false }));
    expect(html).toContain('href="/demo/project/tracing?status=error"');
    expect(html).toContain("0/4");
    expect(html).toContain('href="/dashboard/p1/quickstart"');
    expect(html).toContain("One prompt in Claude Code");
    expect(html).not.toContain("Every step, what it cost");
  });

  it("sends a project with runs to its own failed runs and its alerts page", () => {
    const html = renderToStaticMarkup(createElement(FinishSetupView, { ...base, hasTrace: true, hasAlert: false }));
    expect(html).toContain('href="/dashboard/p1/tracing?status=error"');
    expect(html).toContain('href="/dashboard/p1/alerts"');
    expect(html).toContain("2/4");
  });
});

describe("markFailedRunSeen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("remembers, per project, that a failed run was opened, and tells the sidebar once", () => {
    const store = new Map<string, string>();
    const events: string[] = [];
    vi.stubGlobal("window", {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
      dispatchEvent: (event: Event) => void events.push(event.type),
    });
    markFailedRunSeen("p1");
    markFailedRunSeen("p1");
    expect([...store.entries()]).toEqual([["uncoil.sidebar.failedRunSeen.p1", "1"]]);
    expect(events).toHaveLength(1);
  });
});
