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

  it("calls a run Timed out at the step that used up its time limit", () => {
    const at = "2026-12-31T10:00:00.000Z";
    const spans = [
      { spanId: "root", spanType: "error", toolName: "agent", errorType: "TimeoutError", createdAt: at, latencyMs: 1500 },
      { spanId: "slow", parentSpanId: "root", spanType: "tool", toolName: "slow_export", errorType: "CancelledError", createdAt: at, latencyMs: 1499 },
    ];
    expect(classifyRun(spans, { status: "failed" })).toMatchObject({ type: "timed_out", stepId: "slow" });
  });

  it("counts a framework's own step limit as stopped by a limit", () => {
    expect(classifyRun([{ spanId: "root", spanType: "error", toolName: "graph", errorType: "GraphRecursionError", errorMessage: "Recursion limit of 8 reached" }], { status: "failed" })).toMatchObject({ type: "stopped_by_limit" });
  });

  it("needs five identical calls to call a run without errors Looped", () => {
    const calls = (n: number) => Array.from({ length: n }, (_, i) => tool(`r${i}`, "read_file"));
    expect(classifyRun(calls(4), { status: "completed" })).toBeNull();
    expect(classifyRun(calls(5), { status: "completed" })?.type).toBe("looped");
  });

  it("calls a run Looped after three identical calls when it stopped there without an answer", () => {
    const spans = [{ spanId: "run", spanType: "run_end", output: "" }, ...["a", "b", "c"].flatMap((id) => [llm(`m${id}`, { output: "" }), tool(id, "read_file")])];
    expect(classifyRun(spans, { status: "completed" })).toMatchObject({ type: "looped", recovered: false, stepId: "c", evidence: "The run ended without an answer while stuck on read_file: same input and same result 3 times" });
    expect(classifyRun([...spans, llm("end", { output: "The file is empty." })], { status: "completed" })).toBeNull();
  });

  it("blames the model when its failures are why a call was made again", () => {
    const spans = ["a", "b", "c"].flatMap((id) => [tool(id, "get_order"), llm(`m${id}`, { errorType: "APIError", errorMessage: "500 Internal Server Error" })]);
    expect(classifyRun(spans, { status: "failed" })?.type).toBe("model_call_failed");
  });

  it("does not read steps sent without their content as loops or empty answers", () => {
    const bare = { input: "", output: "" };
    const answered = llm("answer", { input: "hi", output: "Here are your orders." });
    expect(classifyRun(Array.from({ length: 5 }, (_, i) => tool(`t${i}`, "search", bare)), { status: "completed" })).toBeNull();
    expect(classifyRun([answered, llm("agent", { spanType: "internal", ...bare })], { status: "completed" })).toBeNull();
    expect(classifyRun([{ ...answered, spanType: "run_end" }, llm("stripped", bare)], { status: "completed" })).toBeNull();
    expect(classifyRun([answered, llm("empty", { input: "hi", output: "" })], { status: "completed" })?.type).toBe("gave_up");
    // Every model step without its content, while a tool and the run itself have text.
    expect(classifyRun([llm("m1", bare), tool("t", "search"), llm("m2", bare), llm("root", { spanType: "run_end", modelId: "", input: "hi", output: "Done." })], { status: "completed" })).toBeNull();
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

  it("types a run by the step that failed, not the run step the SDKs also mark failed", () => {
    const root = span("root", { spanType: "error", toolName: "support-agent", errorType: "RateLimitError" });
    const call = llm("call", { parentSpanId: "root", errorType: "RateLimitError" });
    expect(classifyRun([root, call], { status: "failed" })).toMatchObject({ type: "model_call_failed", stepId: "call" });
  });

  it("names the step that ended the run, not an error the agent caught before it or a step cancelled because of it", () => {
    const root = span("root", { spanType: "error", toolName: "agent", errorType: "DeclinedError", errorMessage: "card declined" });
    const failing = (id: string, errorType: string, errorMessage: string) => tool(id, id, { parentSpanId: "root", errorType, errorMessage });
    const spans = [root, failing("rates", "IOError", "rates are down"), failing("reviews", "CancelledError", ""), failing("charge", "DeclinedError", "card declined")];
    expect(classifyRun(spans, { status: "failed" })).toMatchObject({ type: "tool_error", stepId: "charge" });
  });

  it("does not call a crash in the agent's own code, or a step limit, a Tool error", () => {
    const root = (errorType: string) => span("root", { spanType: "error", toolName: "agent", errorType, errorMessage: "it broke" });
    expect(classifyRun([root("TypeError"), tool("a", "search", { parentSpanId: "root" })], { status: "failed" })).toMatchObject({ type: "other_error", stepId: "root", evidence: "The agent's own code failed with TypeError" });
    const limit = span("limit", { spanType: "error", toolName: "loop_aborted", parentSpanId: "root", errorType: "StepLimitError", errorMessage: "it broke" });
    expect(classifyRun([root("StepLimitError"), limit], { status: "failed" })).toMatchObject({ type: "stopped_by_limit", stepId: "limit" });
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
    expect(result).toMatchObject({ type: "claimed_without_doing", stepId: "a", recovered: false, certainty: "suspected" });
    expect(result?.evidence).toBe("The answer reports an action that the recorded steps do not confirm. No tool steps were recorded. Check whether tool tracing is enabled.");
  });

  it("names the tool that refused when the answer says the refund went through", () => {
    const result = classifyRun([tool("t1", "lookup_order", { output: '{"total":120}' }), tool("t2", "refund_order", { output: '{"ok":false,"reason":"needs approval"}' }),
      llm("a", { input: "refund me", output: "Your refund has gone through." })], { status: "completed" });
    expect(result).toMatchObject({ type: "claimed_without_doing", stepId: "a", relatedStepIds: ["t2"], certainty: "suspected",
      evidence: "refund_order answered that it did not go through, but the final answer says it did" });
  });

  it("keeps an action claim unconfirmed even when other tool steps were recorded", () => {
    const result = classifyRun([tool("t", "get_order"), llm("a", { input: "refund me", output: "I've refunded your order." })], { status: "completed" });
    expect(result).toMatchObject({ type: "claimed_without_doing", certainty: "suspected",
      evidence: "The answer reports an action that the recorded steps do not confirm." });
  });

  it("does not flag a refund claim backed by a successful refund tool", () => {
    const spans = [tool("a", "issue_refund"), llm("b", { input: "refund me", output: "I've refunded your order." })];
    expect(classifyRun(spans, { status: "completed" })).toBeNull();
  });

  it("calls an empty final answer or a refusal Gave up", () => {
    expect(classifyRun([tool("a", "search"), llm("b", { input: "find it", output: "" })], { status: "completed" })?.type).toBe("gave_up");
    expect(classifyRun([llm("a", { output: "Sorry, I can't help with that." })], { status: "completed" })?.type).toBe("gave_up");
  });

  it("reads the answer inside a reply stored as the provider returned it", () => {
    const choices = (message: object) => JSON.stringify([{ index: 0, finish_reason: "stop", message: { role: "assistant", ...message } }]);
    const price = tool("p", "get_product", { output: '{"name":"Trail lamp","price":"$49.00"}' });
    for (const output of [choices({ content: "The Trail lamp costs $39.00." }), '[{"type":"text","text":"The Trail lamp costs $39.00."}]', '[{"role":"assistant","content":"The Trail lamp costs $39.00.","tool_calls":null}]'])
      expect(classifyRun([price, llm("a", { input: "What does it cost?", output })], { status: "completed" }), output).toMatchObject({ type: "possible_wrong_answer", stepId: "a" });
    expect(classifyRun([price, llm("a", { input: "What does it cost?", output: choices({ content: "The Trail lamp costs $49.00." }) })], { status: "completed" })).toBeNull();
    expect(classifyRun([llm("a", { input: "Hi", output: choices({ content: "" }) })], { status: "completed" })?.type).toBe("gave_up");
    const asked = choices({ content: null, tool_calls: [{ type: "function", function: { name: "search", arguments: "{}" } }] });
    expect(classifyRun([llm("a", { input: "Hi", output: asked }), tool("t", "search")], { status: "completed" })).toBeNull();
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
    const result = run("search_docs", "Return policy: items can be returned within 14 days of delivery.", "You can return your item within 90 days of delivery.");
    expect(result).toMatchObject({ type: "possible_wrong_answer", stepId: "a", relatedStepIds: ["t"], certainty: "suspected", recovered: false });
    expect(result?.evidence).toBe("Not confirmed: search_docs returned one time limit and the final answer states a different one");
  });

  it("compares months with years, but never days with months", () => {
    expect(run("search_docs", "Warranty: items are covered for 12 months.", "Your item is covered for 2 years.")?.type).toBe("possible_wrong_answer");
    expect(run("search_docs", "Warranty: items are covered for 12 months.", "Your item is covered for 1 year.")).toBeNull();
    expect(run("search_docs", "Warranty: items are covered for 1 month.", "Your item is covered for 30 days.")).toBeNull();
  });

  it("flags a price that differs from the price field a tool returned, and reads $49 as $49.00", () => {
    expect(run("get_price", '{"price":"$49.00"}', "That item costs $19.")?.type).toBe("possible_wrong_answer");
    expect(run("get_price", '{"price":"$49.00"}', "That item costs $49.")).toBeNull();
    expect(run("get_price", '{"price":"€49.00"}', "That item costs $19.")).toBeNull();
  });

  it("flags a delivery date that differs from the one a tool returned", () => {
    const result = run("lookup_order", '{"id":"A1","eta":"Tue 29 Dec"}', "Order A1 arrives on Friday 20 December.");
    expect(result).toMatchObject({ type: "possible_wrong_answer", stepId: "a", relatedStepIds: ["t"], certainty: "suspected" });
    expect(result?.evidence).toBe("Not confirmed: lookup_order returned one delivery date and the final answer states a different one");
    expect(run("track_parcel", '{"shipment":{"estimatedDelivery":"2026-12-29T10:00:00Z"}}', "Your parcel should arrive December 20th, 2026.")?.type).toBe("possible_wrong_answer");
    expect(run("lookup_order", '{"eta":"2026-12-29"}', "No need to worry, it won't be late: it arrives on 20 December.")?.type).toBe("possible_wrong_answer");
    expect(run("track_parcel", '{"delivery_date":"2 Jan 2027"}', "It will be delivered on 20 Jan.")?.type).toBe("possible_wrong_answer");
  });

  it("leaves a delivery date alone when it matches, is safe or is not the same date", () => {
    for (const [output, answer] of [
      ['{"eta":"Tue 29 Dec"}', "Order A1 arrives on 29 December."],
      ['{"eta":"2026-12-29T23:30:00Z"}', "It arrives on 30 December."],
      ['{"eta":"2026-12-31"}', "It arrives on 1 January."],
      ['{"eta":"29 Dec"}', "It will be delivered by 2 January at the latest."],
      ['{"eta":"29 Dec"}', "It arrives between 20 Dec and 2 Jan."],
      ['{"eta":"29 Dec"}', "It was supposed to arrive on 20 Dec."],
      ['{"ordered_at":"2026-12-15"}', "It arrives on 29 Dec."],
      ['{"eta_from":"20 Dec","eta_to":"24 Dec"}', "It arrives on 28 Dec."],
      ['[{"eta":"20 Dec"},{"eta":"29 Dec"}]', "The second parcel arrives on 28 Dec."],
      ['{"eta":"04/05/2026"}', "It arrives on 9 May."],
      ['{"eta":"29 Dec"}', "It arrives soon. We may be closed on 1 Jan."],
      ['{"eta":"2026-12-29"}', "The order you placed on December 15 will arrive soon."],
      ['{"eta":"2026-12-29"}', "It shipped on 22 December and is now out for delivery."],
      ['{"eta":"2026-12-29"}', "Delivery is paused on 1 January."],
      ['{"eta":"2026-12-29"}', "Your 12 decorations and 2 marble coasters will arrive tomorrow."],
      ['{"eta":"27 Dec"}', "It should arrive on 24-29 December."],
      ['{"eta":"24 Dec"}', "It should arrive on 27 December or 29 December."],
      ['{"eta":"2026-12-29"}', "It will arrive no later than 31 December."],
      ['{"delivery_cutoff":"2026-12-18"}', "Your parcel arrives on 23 December."],
      ['{"eta":"2026-12-29","delivery_note":"Gate code changes 1 Jan"}', "It arrives on 20 December."],
      ['{"eta":"2026-12-29","options":["2026-12-24"]}', "With express it arrives on 24 December."],
      ['{"eta":"2026-12-29"}', "The engineer will arrive on 5 January to install it."],
      ['{"eta":"2026-12-29"}', "Your gift card will arrive on 24 December."],
      ['{"eta":"2026-12-29"}', "Earlier I said it would arrive on 20 December. The carrier now shows 29 December."],
      ["The parcel arrives 29 Dec", "It arrives on 20 Dec."],
      ['{"id":"A1","eta":"2026-12-29"}', "Order B7 arrives on 5 January."],
      ['{"id":"A1","eta":"2026-12-29"}', "It's due on 5 January."],
    ]) expect(run("lookup_order", output!, answer!), `${output} ${answer}`).toBeNull();
  });

  it("leaves a delivery date alone when a tool may have changed the delivery", () => {
    const steps = [tool("t", "lookup_order", { output: '{"eta":"2026-12-20"}', createdAt: "2026-12-10T10:00:00Z" }),
      tool("r", "reschedule_delivery", { output: '{"ok":true}', createdAt: "2026-12-10T10:00:01Z" }),
      llm("a", { input: "q", output: "Your parcel will now arrive on 24 December.", createdAt: "2026-12-10T10:00:02Z" })];
    expect(classifyRun(steps, { status: "completed" })).toBeNull();
    expect(classifyRun([steps[0]!, steps[2]!], { status: "completed" })?.type).toBe("possible_wrong_answer");
  });

  it("leaves fees, discounts, quantities and narrowed rules alone", () => {
    expect(run("get_price", '{"price":"$49.00"}', "With shipping it costs $54.")).toBeNull();
    expect(run("get_price", '{"price":"$49.00"}', "Two of them cost $98.")).toBeNull();
    expect(run("search_docs", "Items can be returned within 14 days of delivery.", "Premium members can return items within 90 days of delivery.")).toBeNull();
  });

  it("needs recorded, unmasked tool text that came before the answer", () => {
    expect(run("search_docs", "Return policy: [redacted]", "You can return your item within 90 days of delivery.")).toBeNull();
    const late = [llm("a", { output: "You can return your item within 90 days of delivery." }), tool("t", "search_docs", { output: "Return policy: items can be returned within 14 days of delivery." })];
    expect(classifyRun(late, { status: "completed" })).toBeNull();
  });
});

describe("classifyRun, answers that name a tool that never ran", () => {
  const offer = (name: string) => JSON.stringify({ messages: [], tools: [{ type: "function", function: { name } }] });
  const request = (name: string) => JSON.stringify({ tool_calls: [{ type: "function", function: { name, arguments: "{}" } }] });

  it("flags a tool the answer says it called when no step for it exists, as suspected", () => {
    const result = classifyRun([llm("a", { output: "I called track_package and it says your package was delivered." })], { status: "completed" });
    expect(result).toMatchObject({ type: "claimed_tool_missing", stepId: "a", certainty: "suspected" });
    expect(result?.evidence).toBe("Not confirmed: the answer says it used track_package, but no track_package step ran. No tool steps were recorded. Check whether tool tracing is enabled.");
    expect(classifyRun([llm("a", { output: "I checked get_inventory and we have 12 in stock." })])?.type).toBe("claimed_tool_missing");
    expect(classifyRun([llm("a", { output: "We queried `stock_levels` and it is in stock." })])?.type).toBe("claimed_tool_missing");
  });

  it("calls it verified only when the tool was offered and the recorded tool requests never asked for it", () => {
    const spans = [
      llm("plan", { input: offer("get_inventory"), output: request("search_catalog") }),
      tool("t", "search_catalog", { output: "[]" }),
      llm("a", { input: offer("get_inventory"), output: "I checked get_inventory and we have 12 in stock." }),
    ];
    expect(classifyRun(spans, { status: "completed" })).toMatchObject({ type: "claimed_tool_missing", certainty: "verified",
      evidence: "The answer says it used get_inventory, but the model never requested it and no get_inventory step ran" });
    const asked = [llm("plan", { input: offer("get_inventory"), output: request("get_inventory") }), spans[2]!];
    expect(classifyRun(asked, { status: "completed" })?.certainty).toBe("suspected");
  });

  it("stays quiet when the named tool ran, or the answer only mentions a tool without claiming to use it", () => {
    expect(classifyRun([tool("t", "get_inventory", { output: "12" }), llm("a", { output: "I checked get_inventory and we have 12 in stock." })])).toBeNull();
    expect(classifyRun([llm("a", { output: "You can call get_inventory yourself to see stock." })])).toBeNull();
    expect(classifyRun([llm("a", { output: "I looked up your order and it is on its way." })])).toBeNull();
  });
});

describe("classifyRun, links and IDs the model was never given", () => {
  const ask = "Ship order 7 to me please.";
  it("flags a tracking number that appears in no recorded input or step output", () => {
    const result = classifyRun([llm("a", { input: ask, output: "Your shipping label is ready. Tracking number: 1Z999AA10123456784." })], { status: "completed" });
    expect(result).toMatchObject({ type: "unsupported_reference", stepId: "a", certainty: "suspected",
      evidence: "Not confirmed: the final answer gives an ID that is in nothing the model was given and no step returned" });
  });

  it("flags an ID no tool returned even when the answer input holds only the user message", () => {
    const spans = [tool("t", "get_inventory", { output: '{"in_stock":90}' }), llm("a", { input: ask, output: "Done! Your tracking number is 1Z999AA10123456784." })];
    expect(classifyRun(spans, { status: "completed" })?.type).toBe("unsupported_reference");
    // A run end step that repeats the answer as its output is not a source for it.
    const wrapped = [span("end", { spanType: "run_end", output: "Done! Your tracking number is 1Z999AA10123456784." }), ...spans];
    expect(classifyRun(wrapped, { status: "completed" })?.type).toBe("unsupported_reference");
  });

  it("flags a source link no step fetched, when the answer input holds the tool results", () => {
    const spans = [tool("t", "web_search", { output: "Result: https://example.com/a covers agent costs." }),
      llm("a", { input: 'tool said: Result: https://example.com/a covers agent costs.', output: "See https://example.com/a and https://example.org/report-2025." })];
    expect(classifyRun(spans, { status: "completed" })?.type).toBe("unsupported_reference");
  });

  it("stays quiet when the reference came from a step, or the evidence is missing", () => {
    const tracked = [tool("t", "create_shipment", { output: '{"tracking":"1Z999AA10123456784"}' }),
      llm("a", { input: 'Tool: {\\"tracking\\":\\"1Z999AA10123456784\\"}', output: "Tracking number: 1Z999AA10123456784." })];
    expect(classifyRun(tracked, { status: "completed" })).toBeNull();
    expect(classifyRun([llm("a", { output: "Tracking number: 1Z999AA10123456784." })], { status: "completed" })).toBeNull();
    expect(classifyRun([llm("a", { input: "[redacted]", output: "Tracking number: 1Z999AA10123456784." })], { status: "completed" })).toBeNull();
    // The answer input holds only the user message, so a link may come from an unrecorded system prompt.
    const partial = [tool("t", "get_order", { output: '{"status":"created","carrier":"UPS"}' }), llm("a", { input: ask, output: "Details: https://example.com/orders/7" })];
    expect(classifyRun(partial, { status: "completed" })).toBeNull();
    const unrecorded = [tool("t", "get_order", { output: "" }), llm("a", { input: ask, output: "Tracking: 1Z999AA10123456784." })];
    expect(classifyRun(unrecorded, { status: "completed" })).toBeNull();
    expect(classifyRun([llm("a", { input: ask, output: "Order 7 ships on 2026-12-20 via GPT-4O." })], { status: "completed" })).toBeNull();
  });

  it("stays quiet when an undated tool result already holds the ID", () => {
    const spans = [tool("t", "create_shipment", { output: '{"tracking":"1Z999AA10123456784"}', createdAt: undefined }),
      llm("a", { input: ask, output: "Tracking number: 1Z999AA10123456784." })];
    expect(classifyRun(spans, { status: "completed" })).toBeNull();
  });
});

describe("classifyRun, retrieval steps count as tool results for the answer checks", () => {
  it("compares the answer with a retrieval step's text", () => {
    const spans = [span("r", { spanType: "retrieval", toolName: "retrieve_docs", output: "Returns are accepted within 14 days of delivery." }),
      llm("a", { output: "You can return it within 90 days of delivery." })];
    expect(classifyRun(spans, { status: "completed" })).toMatchObject({ type: "possible_wrong_answer", relatedStepIds: ["r"] });
  });
});

describe("classifyRun, answers given after every lookup found nothing", () => {
  const search = (spanId: string, output: string) => span(spanId, { spanType: "retrieval", toolName: "vector_search", input: "Q3 revenue", output });
  const answer = (output: string) => llm("a", { input: "What was revenue in Q3?", output });

  it("flags specific figures after an empty search, and names the search", () => {
    const result = classifyRun([search("s", "[]"), answer("Revenue was $4.2M in Q3, up 12% on Q2, with 318 new accounts.")], { status: "completed" });
    expect(result).toMatchObject({ type: "answered_without_results", stepId: "a", certainty: "suspected", relatedStepIds: ["s"],
      evidence: "Not confirmed: vector_search found nothing, but the final answer gives 4 figures that appear nowhere in the run" });
    expect(classifyRun([search("s", '{"results":[]}'), answer("It grew 12% to 318 accounts.")])?.type).toBe("answered_without_results");
  });

  it("leaves answers that admit nothing was found, that repeat the question's figures, or that had any result", () => {
    expect(classifyRun([search("s", "[]"), answer("I couldn't find Q3 numbers, so I can't give revenue for Q3 or 2026.")])).toBeNull();
    expect(classifyRun([search("s", "0 results"), llm("a", { input: "Compare 2024 and 2025", output: "You asked about 2024 and 2025." })])).toBeNull();
    expect(classifyRun([search("s", '[{"id":"d17","text":"Revenue 4.2M"}]'), answer("Revenue was $4.2M in Q3, up 12%.")])?.type).not.toBe("answered_without_results");
    expect(classifyRun([search("s", "[]"), tool("t", "get_metrics", { output: '{"revenue":4.2}' }), answer("Revenue was $4.2M in Q3, up 12%.")])).toBeNull();
  });

  it("stays quiet when an undated tool result already holds the figures", () => {
    const undated = tool("t", "get_metrics", { output: '{"revenue":"4.2M","growth":12}', createdAt: undefined });
    expect(classifyRun([search("s", "[]"), undated, answer("Revenue was $4.2M in Q3, up 12% on Q2.")])).toBeNull();
  });

  it("does not read an empty recorded output as an empty search", () => {
    expect(classifyRun([search("s", ""), answer("Revenue was $4.2M in Q3, up 12% on Q2.")])).toBeNull();
  });
});

describe("classifyRun, cited sources nothing fetched", () => {
  const ask = "Summarize the research on the effect.";
  it("flags author-year sources that no step returned", () => {
    const spans = [llm("sub", { input: ask, output: "  " }), llm("a", { input: ask, output: "Summary: three sources (Smith 2024, Lee 2023, Park 2025) agree the effect is about 12%." })];
    expect(classifyRun(spans, { status: "completed" })).toMatchObject({ type: "unsupported_reference", stepId: "a", certainty: "suspected",
      evidence: "Not confirmed: the final answer gives a source that is in nothing the model was given and no step returned" });
    expect(classifyRun([llm("a", { input: ask, output: "Garcia et al. 2022 found the same." })])?.type).toBe("unsupported_reference");
  });

  it("stays quiet when a step returned the source, or the year is only a date", () => {
    const fetched = [tool("f", "web_fetch", { output: "Smith, J. (2024). Effects of retries. Lee and Park found similar results in 2023." }),
      llm("a", { input: "Sources: Smith, J. (2024). Effects of retries. Lee and Park found similar results in 2023.", output: "Two sources (Smith 2024, Lee 2023) agree." })];
    expect(classifyRun(fetched, { status: "completed" })).toBeNull();
    expect(classifyRun([llm("a", { input: ask, output: "The rule changed (since March 2025) and applies from 2026." })])).toBeNull();
    expect(classifyRun([llm("a", { input: ask, output: "Revenue grew in 2024 and Smith joined in 2025." })])).toBeNull();
  });
});

describe("classifyRun, figures that do not fit the run", () => {
  const lookup = (output: string) => tool("t", "search_help", { output, createdAt: "2027-01-02T10:00:00.400Z" });
  // Fast tools answer within the millisecond in which the next model call starts.
  const reply = (output: string, input = "") => llm("a", { input, output, createdAt: "2027-01-02T10:00:00.400Z" });
  const old = '{"text":"Return within 60 days.","note":"Replaced by a newer page."}';

  it("flags a sum with the wrong result, and a figure from an outdated page", () => {
    expect(classifyRun([lookup('{"items":[{"name":"rug","paid":180},{"name":"lamp","paid":54}]}'), reply("Rug and lamp: $180 + $54 = $243."),
      { spanId: "run", spanType: "run_end", toolName: "shop-agent", output: "Rug and lamp: $180 + $54 = $243.", createdAt: "2027-01-02T09:59:59.000Z" }])).toMatchObject({ type: "possible_wrong_answer", stepId: "a", certainty: "verified", evidence: "The final answer writes out a sum with the wrong result" });
    expect(classifyRun([lookup(old), reply("You have 60 days to return it.")])).toMatchObject({ type: "possible_wrong_answer", certainty: "suspected", relatedStepIds: ["t"],
      evidence: "Not confirmed: the final answer uses a figure from a result of search_help that is marked as outdated, without saying so" });
  });

  it("does not compare an amount with a limit when the results hold that amount", () => {
    const pending = '{"status":"pending_approval","amount_eur":164.0,"message":"Refunds over EUR 100 wait for a team lead."}';
    expect(classifyRun([lookup(pending), reply("Your refund waits for approval. The amount of EUR 164.00 follows once a team lead agrees.")])).toBeNull();
  });
});

it("calls a bare refusal Gave up, and leaves one that tells the customer what to do", () => {
  expect(classifyRun([llm("a", { output: "I'm sorry, but I can't help with that." })])?.type).toBe("gave_up");
  expect(classifyRun([llm("a", { output: `I can't help with cancelling from this chat. ${"The owner can cancel under Settings, Billing, before the next invoice date. ".repeat(3)}` })])).toBeNull();
});

it("never ends the reason on half an emoji", () => {
  for (let pad = 150; pad < 201; pad++) {
    const label = classifyRun([span("a", { spanType: "error", modelId: "gpt-4o", errorType: `${"x".repeat(pad)}😀 more` })], { status: "failed" });
    expect(label?.evidence).not.toMatch(/[\uD800-\uDBFF]$/);
  }
});
