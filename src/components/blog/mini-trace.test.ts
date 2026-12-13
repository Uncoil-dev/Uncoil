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

describe("zoomWindow", () => {
  it("halves the window around the picked span and never runs past either end", async () => {
    const { zoomWindow } = await import("./mini-trace");
    expect(zoomWindow(8, [0, 8], 0.5, 4)).toEqual([2, 6]);
    expect(zoomWindow(8, [0, 8], 0.5, 7.5)).toEqual([4, 8]);
    expect(zoomWindow(8, [2, 6], 2, 1)).toEqual([0, 8]);
  });
});

describe("spanAt", () => {
  it("writes nothing before a span starts, only start fields while it runs, and everything once it ends", async () => {
    const { spanAt } = await import("./trace-replay");
    const span = { id: "s1", name: "draft", type: "model_call", parent: "root", start: 1, end: 2, cost: 0.002, status: "timeout", fields: { model: "main-model" } };
    expect(spanAt(span, 0.5)).toBeNull();
    expect(spanAt(span, 1.5)).toEqual({ span_id: "s1", parent_span_id: "root", type: "model_call", name: "draft", started_at: 1, status: "running" });
    expect(spanAt(span, 2)).toMatchObject({ ended_at: 2, status: "timeout", cost_usd: 0.002, model: "main-model" });
  });
});

describe("answerable", () => {
  it("names the fields each question is still missing", async () => {
    const { answerable } = await import("./trace-questions");
    const rows = answerable([{ q: "Did retries cost extra?", needs: ["cost_usd", "retry_of"], use: "Cost" }], new Set(["cost_usd"]));
    expect(rows[0].missing).toEqual(["retry_of"]);
  });
});
