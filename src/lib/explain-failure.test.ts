import assert from "node:assert/strict";
import test from "node:test";

import { explainFailure, type ExplainSpan } from "./explain-failure.ts";

let n = 0;
function span(over: Partial<ExplainSpan>): ExplainSpan {
  n += 1;
  return {
    spanId: `s${n}`,
    spanType: "llm",
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(),
    latencyMs: 100,
    costUsd: 0.01,
    inputTokens: 10,
    outputTokens: 5,
    ...over,
  };
}

test("returns null when nothing failed", () => {
  assert.equal(explainFailure([span({}), span({ spanType: "tool", toolName: "search" })]), null);
});

test("tool timeout names the tool and duration and says the outcome is unknown", () => {
  const r = explainFailure([
    span({ spanType: "tool", toolName: "search", errorMessage: "ETIMEDOUT", latencyMs: 30000 }),
    span({ spanType: "llm", modelId: "gpt-4o" }),
  ]);
  assert.equal(
    r?.sentence1,
    "`search` timed out after 30.0s. Its outcome is unknown: it may have run.",
  );
  assert.equal(r?.stepIndex, 1);
  assert.equal(r?.totalSteps, 2);
  assert.equal(r?.afterTokens, 0);
});

test("a tool that raised an error quotes the error, not an empty output", () => {
  const r = explainFailure([
    span({ spanType: "tool", toolName: "get_order", errorType: "ServiceError", errorMessage: "503 Service Unavailable", output: null }),
    span({ spanType: "llm", modelId: "gpt-4o" }),
  ]);
  assert.ok(!/returned nothing/.test(r?.sentence1 ?? ""));
  assert.match(r?.sentence1 ?? "", /`get_order`\)? failed with "503 Service Unavailable"\. The model answered after this failure\.$/);
});

test("a model call that timed out does not claim it may have run", () => {
  const r = explainFailure([span({ modelId: "gpt-4o", errorMessage: "request timed out", latencyMs: 60000 })]);
  assert.ok(!/may have run|outcome is unknown/.test(r?.sentence1 ?? ""));
});

test("several independent failures are listed, with no claim that one caused the rest", () => {
  const root = span({ spanType: "agent" });
  const r = explainFailure([
    root,
    span({ spanType: "tool", toolName: "get_order", parentSpanId: root.spanId, errorMessage: "404 not found" }),
    span({ spanType: "tool", toolName: "get_user", parentSpanId: root.spanId, timedOut: true, errorMessage: "timed out" }),
    span({ spanType: "tool", toolName: "send_email", parentSpanId: root.spanId, errorMessage: "missing field: to" }),
  ]);
  assert.equal(r?.sentence1, "3 steps failed: get_order (404 not found), get_user (timed out), send_email (missing field: to). `get_user` may have run: its outcome is unknown.");
  assert.equal(r?.stepName, "get_order");
});

test("model 401 reports a rejected key at the step number", () => {
  const r = explainFailure([span({}), span({ modelId: "claude-x", errorMessage: "401 Unauthorized" })]);
  assert.equal(
    r?.sentence1,
    "The call to claude-x was rejected because the API key is missing or invalid, so the agent stopped at step 2.",
  );
});

test("model 429 reports the cost of the retries after it", () => {
  const r = explainFailure([
    span({ modelId: "gpt-4o", errorMessage: "429 rate limit exceeded", latencyMs: 100 }),
    span({ costUsd: 0.02 }),
    span({ costUsd: 0.03 }),
  ]);
  assert.equal(r?.sentence1, "gpt-4o rate-limited the agent at step 1; the retries that followed cost $0.05 and still failed.");
  assert.equal(r?.afterUsd, 0.05);
  assert.ok(Math.abs((r?.burnedUsd ?? 0) - 0.06) < 1e-9);
});

test("parse error after a model span blames the failing step", () => {
  const r = explainFailure([
    span({ modelId: "gpt-4o" }),
    span({ spanType: "tool", toolName: "parse_order", errorMessage: "Unexpected token in JSON at position 0" }),
  ]);
  assert.equal(r?.sentence1, "gpt-4o returned text your code couldn't parse, so `parse_order` crashed on its output.");
});

test("same tool called five times with identical input is a loop", () => {
  const calls = Array.from({ length: 5 }, () => span({ spanType: "tool", toolName: "fetch", input: "{\"q\":1}" }));
  const r = explainFailure([...calls.slice(0, 4), { ...calls[4], errorMessage: "boom" }]);
  assert.equal(r?.sentence1, "The agent looped on `fetch` 5 times with the same input, and never got past step 5.");
});

test("the same tool called five times without recorded inputs is not called a loop", () => {
  const calls = Array.from({ length: 5 }, () => span({ spanType: "tool", toolName: "fetch", input: "" }));
  const r = explainFailure([...calls.slice(0, 4), { ...calls[4], errorMessage: "boom" }]);
  assert.ok(r);
  assert.doesNotMatch(r.sentence1, /looped/);
});

test("step limit error", () => {
  const r = explainFailure([span({ errorMessage: "Max iterations reached" })]);
  assert.equal(r?.sentence1, "The agent hit its step limit without finishing.");
});

test("fallback redacts and truncates the error text", () => {
  const msg = `bad thing for dev@example.com ${"x".repeat(200)}`;
  const r = explainFailure([span({ spanType: "tool", toolName: "send", errorMessage: msg })]);
  assert.ok(r?.sentence1.startsWith("Step 1 (`send`) failed with \""));
  assert.ok(!r?.sentence1.includes("dev@example.com"));
  assert.ok(!/depended on it/.test(r?.sentence1 ?? ""));
});

test("spans are ordered by start time before picking the first failure", () => {
  const late = span({ spanType: "error", errorMessage: "later", createdAt: "2026-01-02T00:00:00.000Z" });
  const early = span({ errorMessage: "earlier", createdAt: "2026-01-01T00:00:00.000Z" });
  assert.equal(explainFailure([late, early])?.stepId, early.spanId);
});

test("a step limit after six identical calls points at the repeated call", () => {
  const calls = Array.from({ length: 6 }, () => span({ spanType: "tool", toolName: "search_catalog", input: "{\"q\":\"brake pad\"}", output: "[]" }));
  const limit = span({ spanType: "error", errorMessage: "Max iterations reached" });
  assert.equal(explainFailure([...calls, { ...limit, errorMessage: "Recursion limit of 25 reached without hitting a stop condition" }])?.stepId, calls[5].spanId);
  const r = explainFailure([...calls, limit]);
  assert.equal(r?.stepId, calls[5].spanId);
  assert.equal(r?.stepIndex, 6);
  assert.equal(r?.sentence1, "The agent called `search_catalog` 6 times with the same input and got `[]` each time, then stopped at its step limit.");
});

test("a step limit after calls that returned new results is not blamed on a repeat", () => {
  const calls = Array.from({ length: 6 }, (_, i) => span({ spanType: "tool", toolName: "search_catalog", input: "{\"q\":\"brake pad\"}", output: `[{"page":${i}}]` }));
  const limit = span({ spanType: "error", errorMessage: "Max iterations reached" });
  const r = explainFailure([...calls, limit]);
  assert.equal(r?.stepId, limit.spanId);
  assert.equal(r?.sentence1, "The agent hit its step limit without finishing.");
});

test("a step limit pointed at a repeated call still names an unrelated failure", () => {
  const calls = Array.from({ length: 6 }, () => span({ spanType: "tool", toolName: "search_catalog", input: "{\"q\":\"brake pad\"}", output: "[]" }));
  const limit = span({ spanType: "error", errorMessage: "Max iterations reached" });
  const cleanup = span({ spanType: "tool", toolName: "close_session", errorMessage: "session already closed" });
  const r = explainFailure([...calls, limit, cleanup]);
  assert.equal(r?.stepId, calls[5].spanId);
  assert.equal(r?.sentence1, "The agent called `search_catalog` 6 times with the same input and got `[]` each time, then stopped at its step limit. Also failed: close_session (session already closed).");
});

test("a run that repeats one failing tool says so instead of listing every failure", () => {
  const root = span({ spanType: "agent" });
  const calls = Array.from({ length: 6 }, (_, i) => span({ spanType: "tool", toolName: "run_tests", parentSpanId: root.spanId, input: `{"n":${i}}`, errorMessage: "AssertionError: expected 3 to equal 4" }));
  const r = explainFailure([root, span({ spanType: "tool", toolName: "edit_file", parentSpanId: root.spanId, errorMessage: "patch does not apply" }), ...calls]);
  assert.equal(r?.sentence1, "`run_tests` failed 6 times with \"AssertionError: expected 3 to equal 4\", and 1 other step failed.");
});

test("two different tools that each failed once are still listed", () => {
  const root = span({ spanType: "agent" });
  const r = explainFailure([
    root,
    span({ spanType: "tool", toolName: "get_user", parentSpanId: root.spanId, errorMessage: "404 not found" }),
    span({ spanType: "tool", toolName: "send_email", parentSpanId: root.spanId, errorMessage: "missing field: to" }),
  ]);
  assert.equal(r?.sentence1, "2 steps failed: get_user (404 not found), send_email (missing field: to).");
});

test("a timeout that is not the only failure keeps the unknown outcome and names the others", () => {
  const root = span({ spanType: "agent" });
  const r = explainFailure([
    root,
    span({ spanType: "tool", toolName: "get_user", parentSpanId: root.spanId, timedOut: true, errorMessage: "timed out", latencyMs: 15000 }),
    span({ spanType: "tool", toolName: "send_email", parentSpanId: root.spanId, errorMessage: "missing field: to" }),
  ]);
  assert.equal(r?.sentence1, "`get_user` timed out after 15.0s. Its outcome is unknown: it may have run. Also failed: send_email (missing field: to).");
});

test("a rejected key keeps its own sentence when an unrelated step also failed, and the mirrored run error is not counted", () => {
  const root = span({ spanType: "error", traceName: "orchestrator", errorType: "AuthenticationError", errorMessage: "401 invalid api key" });
  const r = explainFailure([
    root,
    span({ spanType: "llm", modelId: "claude-sonnet-5-5", parentSpanId: root.spanId, errorType: "AuthenticationError", errorMessage: "401 invalid api key" }),
    span({ spanType: "tool", toolName: "web_fetch", parentSpanId: root.spanId, errorMessage: "blocked by robots.txt" }),
  ]);
  assert.equal(r?.stepName, "claude-sonnet-5-5");
  assert.match(r?.sentence1 ?? "", /^The call to claude-sonnet-5-5 was rejected because the API key is missing or invalid, so the agent stopped at step 2\. Also failed: web_fetch \(blocked by robots\.txt\)\.$/);
});

test("retries of one model call that all fail with the same error add no other-failures note", () => {
  const r = explainFailure([
    span({ modelId: "gpt-4o", errorMessage: "429 rate limit exceeded" }),
    span({ modelId: "gpt-4o", errorMessage: "429 rate limit exceeded" }),
  ]);
  assert.ok(!/Also failed|steps failed/.test(r?.sentence1 ?? ""));
});

test("an agent that failed at its end does not claim a model answered after it", () => {
  const at = (s: number) => new Date(Date.UTC(2026, 0, 2, 0, 0, s)).toISOString();
  const r = explainFailure([
    span({ spanId: "root", spanType: "error", toolName: "docs-helper", errorType: "Error", errorMessage: "Agent stopped after 8 steps", latencyMs: 9000, createdAt: at(0) }),
    span({ modelId: "gpt-4o", createdAt: at(3) }),
  ]);
  assert.match(r?.sentence1 ?? "", /failed with "Agent stopped after 8 steps"\.$/);
});
