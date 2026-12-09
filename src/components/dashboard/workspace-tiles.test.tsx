// @vitest-environment node
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { badgeLetter, planLabel, ProjectTile, WorkspaceHeader } from "./workspace-tiles";

describe("workspace tiles", () => {
  it("derives the badge letter and plan label with fallbacks", () => {
    expect(badgeLetter("  retry-test")).toBe("R");
    expect(badgeLetter("")).toBe("?");
    expect(planLabel("pro")).toBe("Pro");
    expect(planLabel(undefined)).toBe("Free");
  });

  it("renders a project tile that links to its dashboard", () => {
    const html = renderToStaticMarkup(createElement(ProjectTile, { name: "sdf", plan: "free", href: "/dashboard/p1" }));
    expect(html).toContain('href="/dashboard/p1"');
    expect(html).toContain(">S<");
    expect(html).toContain("Open dashboard");
  });

  it("shows the workspace name and counters in the header", () => {
    const html = renderToStaticMarkup(createElement(WorkspaceHeader, { name: "Personal", line: "x", projects: 2, people: 1, plan: "Free", action: null }));
    expect(html).toContain(">Personal<");
    expect(html).toContain("Projects");
    expect(html).toContain("People");
  });
});
