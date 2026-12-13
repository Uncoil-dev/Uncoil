// @vitest-environment node
import { describe, expect, it } from "vitest";
import { lineSet } from "./step-through";

describe("lineSet", () => {
  it("reads single lines, ranges and lists of both", () => {
    expect([...lineSet("3")]).toEqual([3]);
    expect([...lineSet("3-5, 9")]).toEqual([3, 4, 5, 9]);
  });
});
