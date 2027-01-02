import { describe, expect, it } from "vitest";
import { canonicalPayload, findRepeatedToolCalls, findStuckEnding, type LoopSpan } from "./trace-loops";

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

describe("findStuckEnding", () => {
  const edit = (id: string) => call(id, "edit_file", '{"path":"a.py"}', "Error: old_text was not found");
  const read = (id: string) => call(id, "read_file", '{"path":"a.py"}', "1  LIMIT = 10");
  const model = (id: string, output = "") => ({ spanId: id, spanType: "llm", modelId: "m", output });
  const end = (output: string) => ({ spanId: "end", spanType: "run_end", output });

  it("names the call a run was repeating when it hit its step limit", () => {
    const steps = ["1", "2", "3"].flatMap((n) => [edit(`e${n}`), read(`r${n}`)]);
    for (const note of ["(Stopped after 25 steps. Say 'continue' to let me keep going.)", "Agent stopped due to max iterations.", "Maximum number of turns reached", "Recursion limit of 25 reached"]) {
      expect(findStuckEnding([end(note), ...steps]), note).toMatchObject({ count: 3, limit: true });
    }
  });

  it("names it when the model kept asking for it and never answered, or the run gave the error back", () => {
    const asked = ["1", "2", "3"].flatMap((n) => [model(`m${n}`), edit(`e${n}`)]);
    expect(findStuckEnding([end(""), ...asked])).toMatchObject({ toolName: "edit_file", count: 3, limit: false });
    expect(findStuckEnding(asked), "still going").toBeNull();
    expect(findStuckEnding([end("It is 10."), ...asked]), "answered").toBeNull();
    expect(findStuckEnding([end("ERROR: exit code 1"), edit("1"), edit("2"), edit("3")])).toMatchObject({ toolName: "edit_file", limit: false });
  });

  it("leaves runs alone that repeat a call for a good reason", () => {
    const poll = (id: string, output: string) => call(id, "job_status", '{"job":9}', output);
    const waiting = ["1", "2", "3", "4"].flatMap((n) => [model(`m${n}`), poll(`p${n}`, "pending")]);
    expect(findStuckEnding([end("Done"), ...waiting, model("m5"), poll("p5", "done")])).toBeNull();
    expect(findStuckEnding([end(""), ...waiting])).toBeNull();
    expect(findStuckEnding([end("Still running."), ...waiting, model("m5", "The job is still running.")])).toBeNull();
    // Code that saves its state a few times after the model is done.
    expect(findStuckEnding([end("Saved"), model("m1"), call("1", "save", "{}"), call("2", "save", "{}"), call("3", "save", "{}")])).toBeNull();
    // The run got past the repeats and did other work before it ran out of steps.
    expect(findStuckEnding([end("Stopped after 3 steps"), edit("1"), edit("2"), edit("3"), read("4"), call("5", "write", "{}")])).toBeNull();
  });
});
