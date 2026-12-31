import { describe, expect, it } from "vitest";
import { canonicalPayload, findRepeatedToolCalls, type LoopSpan } from "./trace-loops";

describe("canonicalPayload", () => {
  it("ignores JSON key order and whitespace and trims plain text", () => {
    expect(canonicalPayload('{ "b": [ {"y":1,"x":2} ], "a": 1 }')).toBe(canonicalPayload('{"a":1,"b":[{"x":2,"y":1}]}'));
    expect(canonicalPayload("  done \n")).toBe("done");
  });

  it("never lets rounding make different numbers compare equal", () => {
    expect(canonicalPayload('{"id":12345678901234567890}')).not.toBe(canonicalPayload('{"id":12345678901234567891}'));
    expect(canonicalPayload("12345678901234567890")).not.toBe(canonicalPayload("12345678901234567891"));
    expect(canonicalPayload('{"n":1.0}')).not.toBe(canonicalPayload('{"n":1}'));
    expect(canonicalPayload('{"b":"12345678901234567890","a":1}')).toBe(canonicalPayload('{"a":1,"b":"12345678901234567890"}'));
  });
});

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

  it("does not call it a loop when the same call gives a new result in the end", () => {
    const poll = (spanId: string, output: string, extra = {}) => ({ spanId, spanType: "tool", toolName: "job_status", input: '{"job":9}', output, ...extra });
    const waiting = ["a", "b", "c", "d", "e"].map((id) => poll(id, "pending"));
    expect(findRepeatedToolCalls([...waiting, poll("f", "done")])).toEqual([]);
    expect(findRepeatedToolCalls([...waiting, poll("f", "", { errorType: "TimeoutError" })])).toHaveLength(1);
  });

  it("ignores calls recorded without any text, which may have been different calls", () => {
    expect(findRepeatedToolCalls(["a", "b", "c"].map((id) => call(id, "read", "", "")))).toEqual([]);
  });

  it("orders the biggest loop first and honours a custom minimum", () => {
    const spans = [call("a", "x", "1"), call("b", "x", "1"), call("c", "y", "1"), call("d", "y", "1"), call("e", "y", "1")];
    expect(findRepeatedToolCalls(spans, 2).map((g) => g.toolName)).toEqual(["y", "x"]);
  });
});
