import assert from "node:assert/strict";
import test from "node:test";
import { recoveredFailures } from "./step-fix.ts";

const step = (spanId: string, at: number, extra: Record<string, string> = {}) => ({ spanId, spanType: "tool_call", toolName: "Bash", createdAt: new Date(at * 1000).toISOString(), errorType: "", ...extra });

test("recoveredFailures marks a failed step the agent got past with a later working call of the same tool", () => {
  const spans = [step("a", 1, { errorType: "tool_error" }), step("b", 2), step("c", 3, { toolName: "Read", errorType: "tool_error" })];
  assert.deepEqual([...recoveredFailures(spans)], ["a"]);
});

test("recoveredFailures leaves a failure that kept happening or ended the run", () => {
  assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error" }), step("b", 2, { errorType: "tool_error" })])], []);
  assert.deepEqual([...recoveredFailures([step("a", 1, { errorType: "tool_error" }), step("b", 2), step("end", 3, { spanType: "error", toolName: "" })])], []);
});
