import assert from "node:assert/strict";
import test from "node:test";
import { validatePayload } from "./ingest-payload.ts";
import { anotherTryFollows, withoutFalseRunFailure } from "./orchestrate-tries.ts";

const chain = { enforcementMode: "observe", fallbackChain: ["a", "b"], maxCostPerRun: null };

function failedTry(model: string, policy: object | string, extra: object = {}, metadata: object = {}) {
  const result = validatePayload({
    spanId: "s", runId: "r", spanType: "error", createdAt: "2026-01-01T00:00:05.000Z", latencyMs: 4000, input: "hi", output: "model down", ...extra,
    metadata: { orchestrationError: true, orchestrationModel: model, orchestrationOriginalModel: "a", orchestrationPolicy: typeof policy === "string" ? policy : JSON.stringify(policy), ...metadata },
  });
  assert.ok(result.ok);
  return result.payload;
}

test("a failed try from an older SDK ends the run only when no other model is certain to follow", () => {
  const send = (...args: Parameters<typeof failedTry>) => withoutFalseRunFailure(failedTry(...args));
  const followed = send("a", chain);
  assert.deepEqual([followed.spanType, followed.errorType, followed.createdAt], ["llm_call", "Error", "2026-01-01T00:00:01.001Z"]);
  assert.equal(send("a", { ...chain, enforcementMode: "enforce" }).spanType, "llm_call");
  assert.equal(send("a", { ...chain, maxCostPerRun: 1 }).spanType, "llm_call");
  assert.equal(send("a", chain, { latencyMs: 9e15 }).createdAt, "2026-01-01T00:00:05.000Z", "an impossible duration leaves the time alone");

  const retried = send("b", chain, { spanType: "llm_call" }, { orchestrationWillRetry: true });
  assert.deepEqual([retried.spanType, retried.errorType, retried.createdAt], ["llm_call", undefined, "2026-01-01T00:00:01.001Z"], "a retried try gets its start too");
  assert.equal(send("a", chain, { spanType: "llm_call", errorType: "Error" }).createdAt, "2026-01-01T00:00:05.000Z", "newer SDKs send the start");

  assert.equal(send("b", chain).spanType, "error", "last model");
  assert.equal(send("a", { ...chain, fallbackChain: [] }).spanType, "error", "no fallback");
  assert.equal(send("a", { ...chain, enforcementMode: "enforce", maxCostPerRun: 1 }).spanType, "error", "a cap may refuse the next model");
  assert.equal(send("a", "{cut").spanType, "error", "unreadable policy");
  assert.equal(send("a", chain, { errorType: "Error" }).spanType, "error", "newer SDK");
});

test("another try follows a failed one when the SDK retries or has a model left", () => {
  assert.equal(anotherTryFollows(failedTry("a", chain)), true, "a model is left");
  assert.equal(anotherTryFollows(failedTry("b", chain)), false, "last model");
  assert.equal(anotherTryFollows(failedTry("b", chain, {}, { orchestrationWillRetry: true })), true, "last model, retried");
  assert.equal(anotherTryFollows(failedTry("a", chain, {}, { orchestrationError: false })), false, "a try that worked");
  assert.equal(anotherTryFollows({ metadata: undefined }), false);
});
