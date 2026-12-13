// @vitest-environment node
import { describe, expect, it } from "vitest";
import { treeRows } from "./mini-trace";

describe("treeRows", () => {
  it("orders spans as a call tree, each parent followed by its children by start time", () => {
    const rows = treeRows([
      { id: "c", name: "c", type: "t", parent: "a", start: 2, end: 3 },
      { id: "a", name: "a", type: "t", start: 0, end: 4 },
      { id: "b", name: "b", type: "t", parent: "a", start: 1, end: 2 },
      { id: "d", name: "d", type: "t", parent: "b", start: 1, end: 1.5 },
    ]);
    expect(rows.map((r) => `${r.id}${r.depth}`)).toEqual(["a0", "b1", "d2", "c1"]);
  });
});
