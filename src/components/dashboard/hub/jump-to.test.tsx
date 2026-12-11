import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JumpTo, jumpTiles, pickProject } from "./jump-to";

const projects = [
  { _id: "a1", name: "Alpha" },
  { _id: "b2", name: "Beta" },
];

describe("pickProject", () => {
  it("prefers the last opened project and falls back to the first", () => {
    expect(pickProject(projects, "b2")?._id).toBe("b2");
    expect(pickProject(projects, "gone")?._id).toBe("a1");
    expect(pickProject([], "a1")).toBeNull();
  });
});

describe("jumpTiles", () => {
  it("points billing and invites at the chosen project", () => {
    const hrefs = jumpTiles(projects[1]).map((t) => t.href);
    expect(hrefs).toEqual(["/docs", "/dashboard/b2/billing", "/dashboard/b2/settings?tab=members"]);
  });

  it("offers only docs when there is no project yet", () => {
    expect(jumpTiles(null).map((t) => t.key)).toEqual(["docs"]);
  });
});

describe("JumpTo", () => {
  it("renders a labelled link tile for each shortcut", () => {
    const html = renderToStaticMarkup(createElement(JumpTo, { projects }));
    expect(html).toContain("Jump to");
    expect(html).toContain('href="/dashboard/a1/billing"');
    expect(html).toContain("Invite your team");
  });
});
