import { describe, expect, it } from "vitest";
import { findRepeatedToolCalls, type LoopSpan } from "./trace-loops";

const call = (spanId: string, toolName: string, input: string, output = "ok", spanType = "tool_call"): LoopSpan => ({ spanId, spanType, toolName, input, output });

describe("findRepeatedToolCalls", () => {
  it("groups identical calls whose JSON differs only in key order and spacing", () => {
    const spans = [call("a", "search", '{"q":"x","n":1}'), call("b", "search", '{ "n": 1, "q": "x" }'), call("c", "search", '{"q":"x","n":1}')];
    expect(findRepeatedToolCalls(spans)).toEqual([{ toolName: "search", count: 3, spanIds: ["a", "b", "c"] }]);
  });

  it("ignores repeats below the threshold, other tools, and calls whose results differ", () => {
    const spans = [
      call("a", "search", "{}"), call("b", "search", "{}"),
      call("c", "poll", "{}", "pending"), call("d", "poll", "{}", "running"), call("e", "poll", "{}", "done"),
      call("f", "llm", "{}", "ok", "llm_call"), call("g", "llm", "{}", "ok", "llm_call"), call("h", "llm", "{}", "ok", "llm_call"),
    ];
    expect(findRepeatedToolCalls(spans)).toEqual([]);
  });

  it("orders the biggest loop first and honours a custom minimum", () => {
    const spans = [call("a", "x", "1"), call("b", "x", "1"), call("c", "y", "1"), call("d", "y", "1"), call("e", "y", "1")];
    expect(findRepeatedToolCalls(spans, 2).map((g) => g.toolName)).toEqual(["y", "x"]);
  });
});
