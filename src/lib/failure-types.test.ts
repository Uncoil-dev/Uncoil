import { describe, expect, it } from "vitest";
import { classifyRun, FAILURE_TYPES, type ClassifySpan } from "./failure-types";

let clock = 0;
const span = (spanId: string, extra: Partial<ClassifySpan> = {}): ClassifySpan => ({
  spanId, spanType: "tool_call", createdAt: new Date(Date.UTC(2026, 11, 9, 12, 0, clock++)).toISOString(), ...extra,
});
const tool = (spanId: string, toolName: string, extra: Partial<ClassifySpan> = {}) => span(spanId, { toolName, input: '{"q":1}', output: "ok", ...extra });
const llm = (spanId: string, extra: Partial<ClassifySpan> = {}) => span(spanId, { spanType: "llm_call", modelId: "gpt-4o", ...extra });

describe("classifyRun", () => {
  it("returns null for a clean run", () => {
    expect(classifyRun([llm("a"), tool("b", "search")], { status: "completed" })).toBeNull();
  });

  it("puts a Spend Guard cost cap first, even when a step also errored", () => {
    const result = classifyRun([tool("a", "search", { errorType: "HTTPError" })], { status: "failed", guardStop: "cost_cap" });
    expect(result).toMatchObject({ type: "stopped_by_limit", evidence: "Spend Guard stopped the run at its cost cap" });
  });

  it("calls a run Looped when its last step timed out after repeating the same call", () => {
    const spans = [tool("a", "search_orders"), tool("b", "search_orders"), tool("c", "search_orders"), tool("d", "search_orders", { output: "", timedOut: true })];
    const result = classifyRun(spans, { status: "failed" });
    expect(result).toMatchObject({ type: "looped", stepId: "c", evidence: "search_orders returned the same result 3 times for the same input" });
  });

  it("needs five identical calls to call a run without errors Looped", () => {
    const calls = (n: number) => Array.from({ length: n }, (_, i) => tool(`r${i}`, "read_file"));
    expect(classifyRun(calls(4), { status: "completed" })).toBeNull();
    expect(classifyRun(calls(5), { status: "completed" })?.type).toBe("looped");
  });

  it("orders ClickHouse times as UTC, so the first failure is found the same on any server", () => {
    const spans = [tool("late", "b", { errorType: "HTTPError", createdAt: "2026-12-09 12:00:02" }), llm("early", { errorType: "RateLimitError", createdAt: "2026-12-09 12:00:01" })];
    expect(classifyRun(spans, { status: "failed" })?.stepId).toBe("early");
  });

  it("does not call a polling tool with changing results Looped", () => {
    const spans = [tool("a", "poll", { output: "1" }), tool("b", "poll", { output: "2" }), tool("c", "poll", { output: "3" })];
    expect(classifyRun(spans, { status: "completed" })).toBeNull();
  });

  it("names a timeout from the error text as well as the flag", () => {
    expect(classifyRun([tool("a", "fetch_invoice", { errorType: "DeadlineExceeded" })], { status: "failed" })?.type).toBe("timed_out");
  });

  it("separates a failed model call from a tool error by the failing step", () => {
    expect(classifyRun([llm("a", { errorType: "RateLimitError" })], { status: "failed" })).toMatchObject({
      type: "model_call_failed", stepId: "a", evidence: "The call to gpt-4o failed with RateLimitError",
    });
    expect(classifyRun([llm("a"), tool("b", "issue_refund", { errorType: "HTTPError" })], { status: "failed" })).toMatchObject({
      type: "tool_error", stepId: "b",
    });
  });

  it("marks a run that completed after a tool error as recovered", () => {
    const result = classifyRun([tool("a", "search", { errorType: "HTTPError" }), tool("b", "search")], { status: "completed" });
    expect(result).toMatchObject({ type: "tool_error", recovered: true, stepId: "a" });
  });

  it("falls back to Other error for a generic error span", () => {
    expect(classifyRun([span("a", { spanType: "error", errorType: "Exception" })], { status: "failed" })?.type).toBe("other_error");
  });

  it("keeps type ids unique", () => {
    expect(new Set(FAILURE_TYPES.map((type) => type.id)).size).toBe(FAILURE_TYPES.length);
  });
});
