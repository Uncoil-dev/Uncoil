import assert from "node:assert/strict";
import test from "node:test";
import { actionableFailures, laterSuccessAfterUncertain, recoveredFailures, runEndedWell } from "./step-fix.ts";

const step = (spanId: string, at: number, extra: Record<string, string> = {}) => ({ spanId, spanType: "tool_call", toolName: "Bash", input: "command", createdAt: new Date(at * 1000).toISOString(), errorType: "", ...extra });

test("recoveredFailures marks a failed step the agent got past with a later working call of the same tool", () => {
  const spans = [step("a", 1, { errorType: "tool_error" }), step("b", 2), step("c", 3, { toolName: "Read", errorType: "tool_error" })];
  assert.deepEqual([...recoveredFailures(spans)], ["a"]);
});

test("recoveredFailures leaves repeated failures unresolved and preserves proven step recovery", () => {
  assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error" }), step("b", 2, { errorType: "tool_error" })])], []);
  assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error" }), step("b", 2), step("end", 3, { spanType: "error", toolName: "" })])], ["a"]);
});

test("recovery requires a distinct later call for the same recorded request", () => {
  const failure = step("a", 1, { errorType: "tool_error" });
  assert.deepEqual([...recoveredFailures([failure, step("b", 1)])], []);
  assert.deepEqual([...recoveredFailures([failure, step("b", 2, { input: "other" })])], []);
  assert.deepEqual([...recoveredFailures([failure, step("b", 2, { input: "" })])], []);
});

test("masked requests cannot establish recovery", () => {
  assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error", input: "[REDACTED_SECRET]" }), step("b", 2, { input: "[REDACTED_SECRET]" })])], []);
});

test("empty and truncated requests cannot establish recovery", () => {
  for (const input of ["{}", "[]", "null", "[cut, 20 more characters]"]) {
    assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error", input }), step("b", 2, { input })])], []);
  }
});

test("failed parents and timed out calls cannot establish recovery", () => {
  const failure = step("a", 1, { errorType: "tool_error" });
  const parent = step("b", 2, { errorType: "tool_error" });
  const child = step("c", 3, { parentSpanId: "b", errorType: "tool_error" });
  assert.deepEqual([...recoveredFailures([failure, parent, child])], []);
  assert.deepEqual([...recoveredFailures([failure, { ...step("b", 2), timedOut: true }])], []);
});

test("partially masked requests cannot establish recovery", () => {
  const input = '{"token":"[REDACTED_API_KEY]","query":"hello"}';
  assert.deepEqual([...recoveredFailures([step("a", 1, { input, errorType: "tool_error" }), step("b", 2, { input })])], []);
});

test("millisecond retries recover only matching requests under the same parent", () => {
  const first = { ...step("a", 1, { parentSpanId: "root", errorType: "tool_error" }), createdAt: "2026-01-01T00:00:00.100Z" };
  const retry = { ...step("b", 1, { parentSpanId: "root" }), createdAt: "2026-01-01T00:00:00.200Z" };
  const other = step("c", 2, { parentSpanId: "different", errorType: "tool_error" });
  assert.deepEqual([...recoveredFailures([first, retry, other])], ["a"]);
  assert.deepEqual([...recoveredFailures([first, { ...retry, parentSpanId: "different" }])], []);
});

test("timed out calls are never recovered by a later identical call", () => {
  const later = step("b", 5);
  const timeouts = [
    { timedOut: true },
    { errorType: "timeout" },
    { errorType: "tool_error", errorMessage: "Request timed out after 30s" },
  ];
  for (const extra of timeouts) {
    for (const toolName of ["Write", "mystery_tool", "Read"]) {
      const first = { ...step("a", 1, { toolName }), ...extra };
      assert.deepEqual([...recoveredFailures([first, { ...later, toolName }])], []);
    }
  }
  assert.deepEqual([...actionableFailures([{ ...step("a", 1), timedOut: true }, step("b", 5)])], ["a"]);
});

test("a success with a failed or timed out descendant at any depth cannot establish recovery", () => {
  const failure = step("a", 1, { errorType: "tool_error" });
  const retry = step("b", 5);
  const mid = step("m", 5, { parentSpanId: "b", toolName: "Other", input: "x" });
  const leaf = (extra: object) => ({ ...step("l", 5, { parentSpanId: "m", toolName: "Leaf", input: "y" }), ...extra });
  assert.deepEqual([...recoveredFailures([failure, retry, mid, leaf({})])], ["a"]);
  assert.deepEqual([...recoveredFailures([failure, retry, mid, leaf({ errorType: "tool_error" })])], []);
  assert.deepEqual([...recoveredFailures([failure, retry, mid, leaf({ timedOut: true })])], []);
});

test("recovery handles deep chains and parent cycles without quadratic work", () => {
  const spans = [step("a", 1, { errorType: "tool_error" }), step("b", 5)];
  for (let i = 0; i < 20000; i++) spans.push(step(`d${i}`, 5, { parentSpanId: i ? `d${i - 1}` : "b", toolName: "T", input: `i${i}` }));
  assert.deepEqual([...recoveredFailures(spans)], ["a"]);
  const cyc = [step("a", 1, { errorType: "tool_error" }), step("b", 5, { parentSpanId: "c" }), step("c", 5, { parentSpanId: "b", errorType: "tool_error" })];
  assert.ok(recoveredFailures(cyc) instanceof Set);
});

test("masked order references are not evidence that two calls match", () => {
  for (const input of ['{"order":"***"}', '{"order":"[MASKED]"}', '"[hidden]"']) {
    assert.deepEqual([...recoveredFailures([step("a", 1, { input, errorType: "timeout" }), step("b", 2, { input })])], []);
  }
});

test("placeholder masks cannot establish recovery, plain short requests still can", () => {
  for (const input of ["<redacted>", "XXXX", "[PII]", "••••", "ls -la /very/long/pa…", "ok ****"]) {
    assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error", input }), step("b", 2, { input })])], [], input);
  }
  for (const input of ["ok", "42", "XXL"]) {
    assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error", input }), step("b", 2, { input })])], ["a"], input);
  }
});

test("a possible write with unknown delivery is never recovered by an identical later call", () => {
  const later = step("b", 5, { toolName: "issue_refund", input: '{"order":"A1","amount":40}' });
  const failures: Array<Record<string, string>> = [
    { errorType: "ECONNRESET" },
    { errorType: "tool_error", errorMessage: "socket hang up" },
    { errorType: "tool_error", errorMessage: "Connection closed before response" },
    { errorType: "tool_error", errorMessage: "client disconnected" },
    { errorType: "tool_error", errorMessage: "503 Service Unavailable" },
    { errorType: "tool_error", errorMessage: "502 Bad Gateway" },
    { errorType: "tool_error", errorMessage: "fetch failed" },
  ];
  for (const failure of failures) {
    const first = step("a", 1, { toolName: "issue_refund", input: '{"order":"A1","amount":40}', ...failure });
    assert.deepEqual([...recoveredFailures([first, later])], [], JSON.stringify(failure));
    assert.deepEqual([...actionableFailures([first, later])], ["a"], JSON.stringify(failure));
  }
});

test("a tool name that starts with a lookup verb is not evidence that the call changed nothing", () => {
  const failures: Array<Record<string, string>> = [
    { errorType: "ECONNRESET" },
    { errorType: "timeout" },
    { errorType: "tool_error", errorMessage: "socket hang up" },
    { errorType: "tool_error", errorMessage: "client disconnected" },
    { errorType: "tool_error", errorMessage: "500 Internal Server Error" },
  ];
  for (const toolName of ["get_or_create_payment", "check_and_charge", "get_order", "lookup", "find_and_refund", "fetchAndSubmit"]) {
    for (const failure of failures) {
      const input = '{"id":7}';
      const first = step("a", 1, { toolName, input, ...failure });
      const later = step("b", 2, { toolName, input });
      assert.deepEqual([...recoveredFailures([first, later])], [], `${toolName} ${JSON.stringify(failure)}`);
      assert.deepEqual([...actionableFailures([first, later])], ["a"], toolName);
      assert.deepEqual([...laterSuccessAfterUncertain([first, later])], ["a"], toolName);
    }
  }
});

test("recovery is still proven for model calls and for writes the service rejected", () => {
  const model = { spanType: "llm_call", toolName: "gpt-4o", input: "prompt" };
  const first = step("a", 1, { ...model, errorType: "ECONNRESET" });
  assert.deepEqual([...recoveredFailures([first, step("b", 2, model)])], ["a"]);
  assert.deepEqual([...laterSuccessAfterUncertain([first, step("b", 2, model)])], []);
  const rejected = step("a", 1, { toolName: "issue_refund", input: '{"order":"A1"}', errorType: "tool_error", errorMessage: "400 invalid amount" });
  assert.deepEqual([...recoveredFailures([rejected, step("b", 2, { toolName: "issue_refund", input: '{"order":"A1"}' })])], ["a"]);
  assert.deepEqual([...laterSuccessAfterUncertain([rejected, step("b", 2, { toolName: "issue_refund", input: '{"order":"A1"}' })])], []);
});

test("runEndedWell goes by the closing step that ends last", () => {
  const at = (spanType: string, second: number, latencyMs = 0) => ({ spanType, createdAt: new Date(second * 1000).toISOString(), latencyMs });
  assert.equal(runEndedWell([at("llm", 1), at("llm", 2), at("run_end", 0, 3000)]), true);
  assert.equal(runEndedWell([at("run_end", 0, 1000), at("error", 0, 3000)]), false);
  assert.equal(runEndedWell([at("error", 1, 1000), at("run_end", 0, 5000)]), true);
  assert.equal(runEndedWell([at("llm", 1)]), false);
});
