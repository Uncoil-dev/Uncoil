import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FinishSetupView, loadIfSamePage, markFailedRunSeen } from "./sidebar-extras";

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

describe("loadIfSamePage", () => {
  const follow = (href: string) => {
    const event = { preventDefault: vi.fn() };
    const location = { href: "https://eu.cloud.uncoil.dev/dashboard/p1/tracing?trace=good", pathname: "/dashboard/p1/tracing", assign: vi.fn() };
    loadIfSamePage(event, href, location);
    return { loaded: location.assign.mock.calls, stopped: event.preventDefault.mock.calls.length };
  };

  it("loads the failed runs when a run is already open on the tracing page, instead of leaving that run on screen", () => {
    expect(follow("/dashboard/p1/tracing?status=error")).toEqual({ loaded: [["/dashboard/p1/tracing?status=error"]], stopped: 1 });
  });

  it("leaves links to other pages to the router", () => {
    expect(follow("/dashboard/p1/alerts")).toEqual({ loaded: [], stopped: 0 });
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
