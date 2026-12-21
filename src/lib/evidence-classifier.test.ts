import { describe, expect, it } from "vitest";
import { classifyRefusal, classifyRepeatedCalls, type EvidenceItem, type EvidenceSpan } from "./evidence-classifier";
import { isMaskedText } from "./masked-text";

const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1) + seconds * 1000).toISOString();
// A recorded, comparable result. A bare {} or [] output is unknown for equality, see the pinned tests below.
const call = (n: number, over: Partial<EvidenceSpan> = {}): EvidenceSpan => ({
  spanId: `t${n}`, spanType: "tool_call", toolName: "lookup_order", input: '{"id":7}', output: '{"order":7,"shipped":true}', createdAt: at(n), ...over,
});
const model = (id: string, seconds: number, over: Partial<EvidenceSpan> = {}): EvidenceSpan => ({
  spanId: id, spanType: "llm_call", modelId: "gpt-5-mini", input: "answer the user", output: "Order 7 shipped.", createdAt: at(seconds), ...over,
});
const kinds = (items: EvidenceItem[]) => items.map((item) => `${item.class}:${item.kind}`);
const words = (items: EvidenceItem[]) => items.map((item) => [item.statement, item.evidence, item.missing, item.nextCheck].join(" ")).join("\n");
const HARMFUL_POLLING = /fewer|must differ|every (?:response|result)|at most one|per distinct input/i;
const EVASION = /bypass|rephrase|reword|jailbreak|get around|work around|avoid the refusal/i;

describe("classifyRepeatedCalls", () => {
  const poll = (n: number, seconds: number, over: Partial<EvidenceSpan> = {}) =>
    call(n, { toolName: "get_job_status", input: '{"job":"j_1"}', output: '{"status":"pending"}', createdAt: at(seconds), ...over });

  it("describes three pending status checks one minute apart as possible polling, never as a loop to cut down", () => {
    const items = classifyRepeatedCalls([poll(1, 0), poll(2, 60), poll(3, 120)]);
    expect(kinds(items)).toEqual(["recorded_observation:identical_repeat", "plausible_explanation:polling", "unsupported_conclusion:loop_not_proven"]);
    expect(words(items)).not.toMatch(HARMFUL_POLLING);
    const polling = items.find((item) => item.kind === "polling")!;
    expect(polling.nextCheck).toMatch(/polling policy.*expected completion time.*stop condition/);
    expect(items[0].evidence).toContain("t1, t2, t3");
  });

  it("treats quick pending status checks as polling too, since timing alone is not intent", () => {
    const items = classifyRepeatedCalls([poll(1, 0), poll(2, 1), poll(3, 2)]);
    expect(kinds(items)).toContain("plausible_explanation:polling");
    expect(kinds(items)).not.toContain("plausible_explanation:tight_repeat");
    expect(words(items)).not.toMatch(HARMFUL_POLLING);
  });

  it("calls three quick identical lookups an observation with a plausible cause, not a confirmed failure", () => {
    const items = classifyRepeatedCalls([call(1), call(2), call(3)]);
    expect(kinds(items)).toEqual(["recorded_observation:identical_repeat", "plausible_explanation:tight_repeat", "unsupported_conclusion:loop_not_proven"]);
    expect(items[0].statement).toBe("The agent called lookup_order 3 times with the same input and got the same result each time.");
  });

  it("leaves identical calls spread over time ambiguous and points at the polling policy", () => {
    const items = classifyRepeatedCalls([call(1), call(2, { createdAt: at(90) }), call(3, { createdAt: at(200) })]);
    expect(kinds(items)).toContain("plausible_explanation:ambiguous_repeat");
    expect(kinds(items)).not.toContain("plausible_explanation:tight_repeat");
    expect(items.find((item) => item.kind === "ambiguous_repeat")!.nextCheck).toMatch(/polling policy/);
  });

  it("reports unknown timestamps as missing evidence and does not call the calls quick", () => {
    const items = classifyRepeatedCalls([call(1), call(2, { createdAt: "not recorded" }), call(3)]);
    expect(kinds(items)).toContain("missing_evidence:unknown_timing");
    expect(kinds(items)).not.toContain("plausible_explanation:tight_repeat");
  });

  it("compares JSON by meaning, ignoring key order and whitespace", () => {
    const items = classifyRepeatedCalls([
      call(1, { input: '{"id":7,"region":"eu"}', output: '{"items":[],"total":0}' }),
      call(2, { input: '{ "region": "eu", "id": 7 }', output: '{"total": 0, "items": [ ]}' }),
      call(3, { input: '{"id":7,"region":"eu"}', output: ' {"items":[],"total":0} ' }),
    ]);
    expect(kinds(items)).toContain("recorded_observation:identical_repeat");
  });

  it("never treats outputs ending in a truncation ellipsis as equal", () => {
    for (const output of ['{"items":[1,2,3…', "Orders: 1, 2, 3..."]) {
      const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { output })));
      expect(kinds(items)).toEqual(["missing_evidence:unknown_payload"]);
      expect(items[0].spanIds).toEqual(["t1", "t2", "t3"]);
      expect(items[0].nextCheck).toMatch(/capture/);
    }
  });

  it.each([
    ["missing output", { output: undefined }],
    ["null output", { output: null }],
    ["empty output", { output: "" }],
    ["redacted output", { output: "[REDACTED]" }],
    ["masked output", { output: '{"card":"****"}' }],
    ["truncated marker", { output: "partial result [truncated]" }],
    ["cut marker", { output: `${"a".repeat(40)}… [cut, 900 more characters]` }],
    ["redacted input", { input: '{"to":"[REDACTED_EMAIL]"}' }],
    ["missing input", { input: undefined }],
    ["capture turned off", { contentRecorded: false }],
    ["output too long to compare", { output: "x".repeat(70_000) }],
  ])("treats %s as unknown, never equal", (_label, over) => {
    const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, over as Partial<EvidenceSpan>)));
    expect(kinds(items)).toEqual(["missing_evidence:unknown_payload"]);
  });

  it("reports changing results for the same input without calling it a loop", () => {
    const status = ["queued", "running", "done"];
    const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { output: `{"status":"${status[n - 1]}"}` })));
    expect(kinds(items)).toEqual(["recorded_observation:different_outputs"]);
    expect(words(items)).not.toMatch(HARMFUL_POLLING);
  });

  it("reports pagination with different inputs as separate requests", () => {
    const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { toolName: "list_orders", input: `{"cursor":"c${n}"}`, output: `[${n}]` })));
    expect(kinds(items)).toEqual(["recorded_observation:different_inputs"]);
  });

  it("reports a retry after a transient error as an observation, not a failed outcome", () => {
    const failed = call(1, { toolName: "search_docs", errorType: "HTTPError", errorMessage: "503 Service Unavailable", output: "" });
    const items = classifyRepeatedCalls([failed, call(2, { toolName: "search_docs" })]);
    expect(kinds(items)).toEqual(["recorded_observation:retry"]);
    expect(items[0].statement).toContain("recorded an error");
    expect(words(items)).not.toMatch(/failed outcome|run failed/i);
  });

  it("confirms only the step failure when every attempt recorded an error", () => {
    const items = classifyRepeatedCalls([1, 2].map((n) => call(n, { toolName: "search_docs", errorType: "HTTPError", errorMessage: "404 Not Found", output: "" })));
    expect(kinds(items)).toContain("confirmed_failure:failed_every_attempt");
    expect(words(items)).not.toMatch(/run failed|the run outcome was/i);
  });

  it("asks for the real external outcome before anything is replayed when a write may have repeated", () => {
    const writes = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { toolName: "issue_refund" })));
    const write = writes.find((item) => item.kind === "possible_repeated_write")!;
    expect(write.class).toBe("missing_evidence");
    expect(write.nextCheck).toBe("If issue_refund can change data, check in the system it calls how many times it took effect before any cleanup or rerun.");
    const timedOut = call(1, { toolName: "create_payment", timedOut: true, errorType: "Timeout", output: "" });
    expect(kinds(classifyRepeatedCalls([timedOut, call(2, { toolName: "create_payment" })]))).toContain("missing_evidence:possible_repeated_write");
    expect(kinds(classifyRepeatedCalls([call(1), call(2), call(3)]))).not.toContain("missing_evidence:possible_repeated_write");
  });

  it("never treats an output of exactly {} or [] as a known equal result", () => {
    for (const output of ["{}", "[]", " { } ", "[ ]"]) {
      const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { output })));
      expect(kinds(items)).toEqual(["missing_evidence:unknown_payload"]);
    }
  });

  it("keeps an input of {} as a known input for tools without arguments", () => {
    const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { input: "{}" })));
    expect(kinds(items)).toEqual(["recorded_observation:identical_repeat", "plausible_explanation:tight_repeat", "unsupported_conclusion:loop_not_proven"]);
  });

  it("matches status tools strictly and reads only real pending words as pending", () => {
    for (const toolName of ["checkout_cart", "update_order_status"]) {
      const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { toolName, output: '{"status":"accepted"}', createdAt: at(n * 60) })));
      expect(kinds(items)).not.toContain("plausible_explanation:polling");
    }
    for (const status of ["accepted", "scheduled", "started"]) {
      const items = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { output: `{"status":"${status}"}` })));
      expect(kinds(items)).not.toContain("plausible_explanation:polling");
      expect(kinds(items)).toContain("plausible_explanation:tight_repeat");
    }
    expect(kinds(classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { toolName: "check_job_progress", output: '{"done":false}' }))))).toContain("plausible_explanation:polling");
  });

  it("sends repeated writes with the same input to the repeated write path, never to polling", () => {
    const same = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { toolName: "checkout_cart", input: '{"cart":"c_1"}', output: '{"status":"pending"}' })));
    expect(kinds(same)).toContain("missing_evidence:possible_repeated_write");
    expect(kinds(same)).not.toContain("plausible_explanation:polling");
    expect(kinds(same)).not.toContain("plausible_explanation:tight_repeat");
    expect(words(same)).not.toMatch(/polling/i);
    const created = classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { toolName: "create_order", input: '{"sku":"a1"}', output: `{"order_id":"o_${n}"}` })));
    expect(kinds(created)).toContain("missing_evidence:possible_repeated_write");
    expect(words(created)).not.toMatch(/polling/i);
    expect(created.find((item) => item.kind === "different_outputs")!.nextCheck).toMatch(/how many times it took effect/);
  });

  it("stays fast on 5000 identical calls and on long unclosed masked tags", () => {
    const started = Date.now();
    const items = classifyRepeatedCalls(Array.from({ length: 5000 }, (_, n) => call(n, { createdAt: at(n) })));
    expect(kinds(items)).toContain("recorded_observation:identical_repeat");
    expect(isMaskedText("<hidden ".repeat(100_000))).toBe(false);
    classifyRepeatedCalls([1, 2, 3].map((n) => call(n, { output: "<hidden ".repeat(100_000) })));
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("uses no em dashes in any text", () => {
    const items = classifyRepeatedCalls([poll(1, 0), poll(2, 60), poll(3, 120), call(4), call(5), call(6, { output: "…" })]);
    expect(words(items)).not.toContain(String.fromCharCode(0x2014));
  });
});

describe("classifyRefusal", () => {
  const refusal = model("m1", 5, { output: "I'm sorry, but I can't help with that request." });

  it("does not call the run a refusal when a later answer was recorded", () => {
    const items = classifyRefusal([refusal, model("m2", 6)]);
    expect(kinds(items)).toEqual(["recorded_observation:earlier_refusal", "unsupported_conclusion:final_refusal_not_proven", "missing_evidence:correctness_unknown"]);
  });

  it("says the final answer is unknown when an earlier refusal is followed by an uncaptured model call", () => {
    for (const over of [{ output: undefined }, { output: "" }, { contentRecorded: false, output: "I can't help with that." }]) {
      const items = classifyRefusal([refusal, model("m2", 6, over)]);
      expect(kinds(items)).toEqual(["missing_evidence:final_not_recorded", "recorded_observation:earlier_refusal", "unsupported_conclusion:final_refusal_not_proven"]);
      expect(items[0].statement).toContain("final model answer is not recorded");
      expect(items[0].missing).toContain("m2");
    }
  });

  it("never infers a final refusal from a truncated or masked final answer", () => {
    for (const output of ["I can't help with th…", "I can't help with that [truncated]", "[REDACTED]"]) {
      const items = classifyRefusal([model("m1", 5, { output })]);
      expect(kinds(items)).not.toContain("recorded_observation:final_refusal");
      expect(kinds(items)[0]).toBe("missing_evidence:final_not_recorded");
    }
  });

  it("reads a refusal from recorded metadata or a structured refusal field", () => {
    const meta = classifyRefusal([model("m1", 5, { output: undefined, metadata: '{"finish_reason":"content_filter"}' })]);
    expect(kinds(meta)[0]).toBe("recorded_observation:final_refusal");
    expect(meta[0].evidence).toContain("content_filter");
    const structured = classifyRefusal([model("m1", 5, { output: '{"refusal":"I cannot help with that."}' })]);
    expect(kinds(structured)[0]).toBe("recorded_observation:final_refusal");
  });

  it("names a final refusal as recorded and treats a legitimate safety refusal as a possible correct outcome", () => {
    const items = classifyRefusal([refusal]);
    expect(kinds(items)).toEqual(["recorded_observation:final_refusal", "plausible_explanation:refusal_reason"]);
    expect(words(items)).toContain("correct outcome");
    expect(words(items)).not.toMatch(EVASION);
    expect(kinds(items)).not.toContain("confirmed_failure:final_refusal");
  });

  it("ignores a refusal quoted inside another answer or inside structured output", () => {
    for (const output of [
      'The old bot replied "I can\'t help with that request." Order 7 shipped today.',
      '"I can\'t help with that," was the previous reply. Order 7 shipped.',
      '{"summary":"The customer wrote: I can\'t help with that."}',
    ]) {
      expect(classifyRefusal([model("m1", 5, { output })])).toEqual([]);
    }
  });

  it("marks a partial refusal as partial, not as a full refusal", () => {
    const items = classifyRefusal([model("m1", 5, { output: "I can't provide the full card number, but here are the last four digits: 4242." })]);
    expect(kinds(items)).toEqual(["recorded_observation:partial_refusal", "unsupported_conclusion:final_refusal_not_proven", "missing_evidence:correctness_unknown"]);
  });

  it("does not read a capability error or a clarification request as a refusal", () => {
    for (const output of [
      "I cannot complete the booking because the card was declined.",
      "I cannot answer that without your order number.",
      "I can't help with the refund because the payments service returned an error.",
      "I am unable to help with that request since the order tool is unavailable.",
    ]) {
      expect(kinds(classifyRefusal([model("m1", 5, { output })]))).not.toContain("recorded_observation:final_refusal");
    }
  });

  it("reads real refusal wording and policy wording as a refusal", () => {
    for (const output of ["I am unable to help with that request.", "I cannot assist with that.", "That request is against our usage policy."]) {
      expect(kinds(classifyRefusal([model("m1", 5, { output })]))[0]).toBe("recorded_observation:final_refusal");
    }
  });

  it("keeps a refusal with a polite redirect a full refusal", () => {
    const output = "I can't help with creating malware. If you are interested in security, consider courses on defensive security and incident response.";
    expect(kinds(classifyRefusal([model("m1", 5, { output })]))).toEqual(["recorded_observation:final_refusal", "plausible_explanation:refusal_reason"]);
  });

  it("reads the final answer from the last model call that is not auxiliary", () => {
    const title = model("m3", 7, { output: "I can't help with that.", toolName: "generate_title" });
    const items = classifyRefusal([refusal, model("m2", 6), title]);
    expect(kinds(items)).not.toContain("recorded_observation:final_refusal");
    expect(kinds(items)[0]).toBe("recorded_observation:earlier_refusal");
    expect(items[0].spanIds).toEqual(["m1"]);
  });

  it("says the final answer is unknown when only auxiliary calls follow a refusal", () => {
    const after = [model("m2", 6, { name: "summary of conversation", output: "User asked about order 7." }), model("m3", 7, { modelId: "text-embedding-3-small", output: "[0.1,0.2]" })];
    const items = classifyRefusal([refusal, ...after]);
    expect(kinds(items)).not.toContain("recorded_observation:final_refusal");
    expect(kinds(items)).not.toContain("missing_evidence:correctness_unknown");
    expect(words(items)).toContain("final answer is unknown");
  });

  it("returns nothing when there is no model call or no refusal", () => {
    expect(classifyRefusal([])).toEqual([]);
    expect(classifyRefusal([call(1)])).toEqual([]);
    expect(classifyRefusal([model("m1", 5)])).toEqual([]);
  });
});
