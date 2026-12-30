// @vitest-environment node
import { describe, expect, it } from "vitest";
import { COSTLIEST_FIRST, NEWEST_FIRST, nextOrder, orderFrom, orderPatch } from "./table-order";
import { patchFilters } from "./tracing-explorer";

/** Clicks one header repeatedly on a real filter query and returns what is left of it each time. */
function clicks(start: Record<string, string>, column: string, times: number) {
  const seen = [start];
  for (let i = 0; i < times; i++) {
    const query = seen[seen.length - 1];
    seen.push(patchFilters(query, orderPatch(nextOrder(orderFrom(query), column, NEWEST_FIRST))));
  }
  return seen.slice(1);
}

describe("sorting a trace list", () => {
  it("goes back to newest first on the third click and keeps the filters", () => {
    expect(clicks({ range: "7d", status: "error" }, "cost", 3)).toEqual([
      { range: "7d", status: "error", sort: "cost", dir: "desc" },
      { range: "7d", status: "error", sort: "cost", dir: "asc" },
      { range: "7d", status: "error" },
    ]);
  });

  it("toggles the start time column between oldest and newest first", () => {
    expect(clicks({}, "startedAt", 2)).toEqual([{ sort: "startedAt", dir: "asc" }, {}]);
  });

  it("returns grouped steps to costliest first, which the URL has to name", () => {
    const order = nextOrder({ sort: "calls", dir: "asc" }, "calls", COSTLIEST_FIRST);
    expect(orderPatch(order)).toEqual({ sort: "cost", dir: "desc" });
  });
});
