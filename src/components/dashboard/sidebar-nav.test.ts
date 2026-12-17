import { describe, expect, it } from "vitest";
import { lockedForVisitors, observeLeaves, scrollFades, sessionInvestigationHref } from "./sidebar-nav";

const href = (view: string) => `/dashboard/p1/${view}`;

describe("observeLeaves", () => {
  it("lists Costs for a live project, pointing at its costs page", () => {
    const leaves = observeLeaves({ liveProject: true, demo: false, synthetic: false, href });
    expect(leaves).toContainEqual({ title: "Costs", href: "/dashboard/p1/costs" });
  });

  it("lists Coding agents only for a live project, since the demo has no coding sessions", () => {
    expect(observeLeaves({ liveProject: true, demo: false, synthetic: false, href })).toContainEqual({ title: "Coding agents", href: "/dashboard/p1/coding-agents" });
    expect(observeLeaves({ liveProject: false, demo: true, synthetic: false, href }).map((leaf) => leaf.title)).not.toContain("Coding agents");
  });

  it("lists Failures right after Topics for a live project only, since it needs stored run labels", () => {
    const titles = observeLeaves({ liveProject: true, demo: false, synthetic: false, href }).map((leaf) => leaf.title);
    expect(titles.slice(1, 3)).toEqual(["Topics", "Failures"]);
    expect(observeLeaves({ liveProject: false, demo: true, synthetic: false, href }).map((leaf) => leaf.title)).not.toContain("Failures");
  });

  it("leaves Costs out of the playground, which has no costs page", () => {
    const leaves = observeLeaves({ liveProject: false, demo: false, synthetic: true, href });
    expect(leaves.map((leaf) => leaf.title)).not.toContain("Costs");
  });
});

describe("lockedForVisitors", () => {
  it("greys out account, project, settings and help in the demo shown inside another page", () => {
    for (const part of ["account", "project", "manage", "help"]) expect(lockedForVisitors({ demo: true, framed: true, part })).toBe(true);
    expect(lockedForVisitors({ demo: true, framed: true, part: "observe" })).toBe(false);
  });

  it("keeps everything usable in the demo opened on its own, and in real projects", () => {
    expect(lockedForVisitors({ demo: true, framed: false, part: "manage" })).toBe(false);
    expect(lockedForVisitors({ demo: false, framed: true, part: "manage" })).toBe(false);
  });
});

describe("observeLeaves before the first run", () => {
  it("lists every page, so a new project's menu matches a busy one", () => {
    const titles = observeLeaves({ liveProject: true, demo: false, synthetic: false, href }).map((leaf) => leaf.title);
    expect(titles).toEqual(["Tracing", "Topics", "Failures", "Steps", "Costs", "Coding agents", "Sessions", "Users", "Alerts"]);
  });
});

describe("scrollFades", () => {
  it("fades only the bottom edge at the top of a list that scrolls", () => {
    expect(scrollFades({ scrollTop: 0, scrollHeight: 900, clientHeight: 500 })).toEqual({ top: false, bottom: true });
  });

  it("fades both edges mid-scroll and only the top at the end", () => {
    expect(scrollFades({ scrollTop: 200, scrollHeight: 900, clientHeight: 500 })).toEqual({ top: true, bottom: true });
    expect(scrollFades({ scrollTop: 400, scrollHeight: 900, clientHeight: 500 })).toEqual({ top: true, bottom: false });
  });

  it("shows no fade when everything fits, even with sub-pixel rounding", () => {
    expect(scrollFades({ scrollTop: 0, scrollHeight: 500.5, clientHeight: 500 })).toEqual({ top: false, bottom: false });
  });
});

it("carries only the trace-name investigation and time range into Sessions", () => {
  const name = "alpha, O'Brien 50% 日本";
  const search = new URLSearchParams({ traceName: encodeURIComponent(name), not_traceName: "beta", range: "7d", status: "error" });
  const href = sessionInvestigationHref("/demo/project/sessions", "/demo/project/tracing", search.toString());
  const params = new URL(href, "http://localhost").searchParams;
  expect(params.get("traceName")).toBe(encodeURIComponent(name));
  expect(params.get("not_traceName")).toBe("beta");
  expect(params.get("range")).toBe("7d");
  expect(params.has("status")).toBe(false);
  expect(sessionInvestigationHref("/demo/project/sessions", "/demo/project/users", search.toString())).toBe("/demo/project/sessions");
});
