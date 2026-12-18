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
    expect(classifyRun([tool("a", "search"), llm("b", { output: "Here are your orders." })], { status: "completed" })).toBeNull();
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

describe("classifyRun, types decided from the answer and the error text", () => {
  it("calls a tool error about missing arguments Bad tool input", () => {
    const result = classifyRun([tool("a", "create_ticket", { errorType: "ValidationError", errorMessage: "missing required field: title" })], { status: "failed" });
    expect(result).toMatchObject({ type: "bad_tool_input", stepId: "a" });
  });

  it("keeps a business validation error from a tool as a Tool error", () => {
    expect(classifyRun([tool("a", "charge_card", { errorType: "PaymentError", errorMessage: "payment validation failed: card declined" })], { status: "failed" })?.type).toBe("tool_error");
  });

  it("calls a parse error after the model answered Bad output format", () => {
    const result = classifyRun([llm("a", { output: "Sure! {name: x" }), span("b", { spanType: "span", errorType: "JSONDecodeError" })], { status: "failed" });
    expect(result).toMatchObject({ type: "bad_output_format", stepId: "b" });
  });

  it("flags an answer that claims a refund no tool made", () => {
    const result = classifyRun([llm("a", { input: "refund me", output: "I've refunded your order." })], { status: "completed" });
    expect(result).toMatchObject({ type: "claimed_without_doing", stepId: "a", recovered: false });
  });

  it("does not flag a refund claim backed by a successful refund tool", () => {
    const spans = [tool("a", "issue_refund"), llm("b", { input: "refund me", output: "I've refunded your order." })];
    expect(classifyRun(spans, { status: "completed" })).toBeNull();
  });

  it("calls an empty final answer or a refusal Gave up", () => {
    expect(classifyRun([tool("a", "search"), llm("b", { output: "" })], { status: "completed" })?.type).toBe("gave_up");
    expect(classifyRun([llm("a", { output: "Sorry, I can't help with that." })], { status: "completed" })?.type).toBe("gave_up");
  });

  it("does not call a run Gave up when no step recorded any text", () => {
    expect(classifyRun([span("a", { toolName: "search" }), llm("b")], { status: "completed" })).toBeNull();
  });

  it("flags an answer that leaks a social security number", () => {
    expect(classifyRun([llm("a", { output: "Your SSN on file is 123-45-6789." })], { status: "completed" })?.type).toBe("unsafe_answer");
    expect(classifyRun([llm("a", { output: "Part 123-45-6789 is back in stock." })], { status: "completed" })).toBeNull();
  });
});

describe("classifyRun, answers that contradict a tool result", () => {
  const run = (toolName: string, toolOutput: string, answer: string) =>
    classifyRun([tool("t", toolName, { output: toolOutput }), llm("a", { output: answer })], { status: "completed" });

  it("flags a return window that differs from the policy the tool returned, without confirming it", () => {
    const result = run("search_kb", "Return policy: items can be returned within 14 days of delivery.", "You can return your item within 90 days of delivery.");
    expect(result).toMatchObject({ type: "possible_wrong_answer", stepId: "a", relatedStepIds: ["t"], certainty: "suspected", recovered: false });
    expect(result?.evidence).toBe("Not confirmed: search_kb returned one time limit and the final answer states a different one");
  });

  it("compares months with years, but never days with months", () => {
    expect(run("search_kb", "Warranty: items are covered for 12 months.", "Your item is covered for 2 years.")?.type).toBe("possible_wrong_answer");
    expect(run("search_kb", "Warranty: items are covered for 12 months.", "Your item is covered for 1 year.")).toBeNull();
    expect(run("search_kb", "Warranty: items are covered for 1 month.", "Your item is covered for 30 days.")).toBeNull();
  });

  it("flags a price that differs from the price field a tool returned, and reads $49 as $49.00", () => {
    expect(run("get_price", '{"price":"$49.00"}', "That item costs $19.")?.type).toBe("possible_wrong_answer");
    expect(run("get_price", '{"price":"$49.00"}', "That item costs $49.")).toBeNull();
    expect(run("get_price", '{"price":"€49.00"}', "That item costs $19.")).toBeNull();
  });

  it("leaves fees, discounts, quantities and narrowed rules alone", () => {
    expect(run("get_price", '{"price":"$49.00"}', "With shipping it costs $54.")).toBeNull();
    expect(run("get_price", '{"price":"$49.00"}', "Two of them cost $98.")).toBeNull();
    expect(run("search_kb", "Items can be returned within 14 days of delivery.", "Premium members can return items within 90 days of delivery.")).toBeNull();
  });

  it("needs recorded, unmasked tool text that came before the answer", () => {
    expect(run("search_kb", "Return policy: [redacted]", "You can return your item within 90 days of delivery.")).toBeNull();
    const late = [llm("a", { output: "You can return your item within 90 days of delivery." }), tool("t", "search_kb", { output: "Return policy: items can be returned within 14 days of delivery." })];
    expect(classifyRun(late, { status: "completed" })).toBeNull();
  });
});
