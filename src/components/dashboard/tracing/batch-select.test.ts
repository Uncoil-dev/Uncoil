import { describe, expect, it } from "vitest";
import { BatchLimitError, MAX_BATCH, keepListed, runBatch, runOutputForCheck, togglePage, toggleRun } from "./batch-select";

describe("batch selection", () => {
  it("toggles runs and stops adding at the batch cap", () => {
    expect(toggleRun(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleRun(["a", "b"], "a")).toEqual(["b"]);
    const full = Array.from({ length: MAX_BATCH }, (_, i) => `r${i}`);
    expect(toggleRun(full, "extra")).toEqual(full);
  });

  it("selects the whole page, clears it when all are selected, and keeps selections from other pages", () => {
    expect(togglePage(["x"], ["a", "b"])).toEqual(["x", "a", "b"]);
    expect(togglePage(["x", "a", "b"], ["a", "b"])).toEqual(["x"]);
  });

  it("forgets runs that left the list", () => {
    expect(keepListed(["a", "b", "c"], ["b", "c", "d"])).toEqual(["b", "c"]);
  });

  it("counts done, skipped and failed runs without stopping on an error", async () => {
    const result = await runBatch(["a", "b", "c", "d"], async (id) => {
      if (id === "b") return false;
      if (id === "c") throw new Error("boom");
      return true;
    }, 2);
    expect(result).toEqual({ done: 2, skipped: 1, failed: 1 });
  });

  it("stops a batch at the limit and skips the runs that were not reached", async () => {
    const seen: string[] = [];
    const result = await runBatch(["a", "b", "c", "d"], async (id) => {
      seen.push(id);
      if (id === "b") throw new BatchLimitError("used up");
      return true;
    }, 1);
    expect(seen).toEqual(["a", "b"]);
    expect(result).toEqual({ done: 1, skipped: 3, failed: 0, limitHit: "used up" });
  });

  it("grades the root step's output, falling back to the last step with one", () => {
    expect(runOutputForCheck([{ parentSpanId: "r", output: "child" }, { parentSpanId: "", output: " answer " }])).toBe("answer");
    expect(runOutputForCheck([{ parentSpanId: "r", output: "first" }, { parentSpanId: "r", output: "last" }])).toBe("last");
    expect(runOutputForCheck([{ parentSpanId: "" }])).toBe("");
  });
});
