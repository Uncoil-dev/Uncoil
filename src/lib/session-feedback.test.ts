import { describe, expect, test } from "vitest";
import { rollUpSessionFeedback } from "./session-feedback";

describe("rollUpSessionFeedback", () => {
  test("sums thumbs and points at the earliest run with a thumbs down", () => {
    const result = rollUpSessionFeedback([
      { runId: "a", up: 2, down: 0 },
      { runId: "b", up: 0, down: 0 },
      { runId: "c", up: 1, down: 2 },
      { runId: "d", up: 0, down: 1 },
    ]);
    expect(result).toEqual({ up: 3, down: 3, net: 0, firstNegativeRunId: "c", firstNegativeTurn: 3 });
  });

  test("reports no negative turn for an all-positive or empty session", () => {
    expect(rollUpSessionFeedback([{ runId: "a", up: 1, down: 0 }]).firstNegativeTurn).toBeNull();
    expect(rollUpSessionFeedback([])).toEqual({ up: 0, down: 0, net: 0, firstNegativeRunId: null, firstNegativeTurn: null });
  });
});
