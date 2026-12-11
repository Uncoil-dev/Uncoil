import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CONNECT_PROMPT, QuickStart, pickEmptyProject } from "./quick-start";

const projects = [{ _id: "a", name: "Alpha" }, { _id: "b", name: "Beta" }];

describe("pickEmptyProject", () => {
  it("returns the first project known to have zero runs", () => {
    expect(pickEmptyProject(projects, { a: 3, b: 0 })?._id).toBe("b");
  });
  it("returns null while counts are unknown or every project has runs", () => {
    expect(pickEmptyProject(projects, {})).toBeNull();
    expect(pickEmptyProject(projects, { a: 1, b: 2 })).toBeNull();
  });
});

describe("QuickStart", () => {
  it("renders nothing until a project is known to be empty", () => {
    expect(renderToStaticMarkup(createElement(QuickStart, { projects }))).toBe("");
  });
  it("uses the connect prompt Uncoil serves at /connect.md", () => {
    expect(CONNECT_PROMPT).toBe("Connect this agent to Uncoil using uncoil.dev/connect.md");
  });
});
