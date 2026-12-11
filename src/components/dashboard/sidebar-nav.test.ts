import { describe, expect, it } from "vitest";
import { lockedForVisitors, observeLeaves, trimForFirstRun } from "./sidebar-nav";

const href = (view: string) => `/dashboard/p1/${view}`;

describe("observeLeaves", () => {
  it("lists Costs for a live project, pointing at its costs page", () => {
    const leaves = observeLeaves({ liveProject: true, demo: false, synthetic: false, showSessions: true, href });
    expect(leaves).toContainEqual({ title: "Costs", href: "/dashboard/p1/costs" });
  });

  it("lists Coding agents only for a live project, since the demo has no coding sessions", () => {
    expect(observeLeaves({ liveProject: true, demo: false, synthetic: false, showSessions: true, href })).toContainEqual({ title: "Coding agents", href: "/dashboard/p1/coding-agents" });
    expect(observeLeaves({ liveProject: false, demo: true, synthetic: false, showSessions: true, href }).map((leaf) => leaf.title)).not.toContain("Coding agents");
  });

  it("lists Failures right after Topics for a live project only, since it needs stored run labels", () => {
    const titles = observeLeaves({ liveProject: true, demo: false, synthetic: false, showSessions: true, href }).map((leaf) => leaf.title);
    expect(titles.slice(1, 3)).toEqual(["Topics", "Failures"]);
    expect(observeLeaves({ liveProject: false, demo: true, synthetic: false, showSessions: true, href }).map((leaf) => leaf.title)).not.toContain("Failures");
  });

  it("leaves Costs out of the playground, which has no costs page", () => {
    const leaves = observeLeaves({ liveProject: false, demo: false, synthetic: true, showSessions: true, href });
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

describe("trimForFirstRun", () => {
  const all = observeLeaves({ liveProject: true, demo: false, synthetic: false, showSessions: true, href });

  it("keeps only Tracing until the project has sent its first run", () => {
    expect(trimForFirstRun(all, false)).toEqual([{ title: "Tracing", href: "/dashboard/p1/tracing" }]);
  });

  it("leaves the full list alone once a run has arrived", () => {
    expect(trimForFirstRun(all, true)).toEqual(all);
  });
});
