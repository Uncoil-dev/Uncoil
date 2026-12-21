import assert from "node:assert/strict";
import test from "node:test";
import { isModelCall, needsReconciliation } from "./delivery-uncertainty.ts";
import { billingEvidence } from "./error-group-fix.ts";

test("every span type billingEvidence reads as a model call is a model call here too", () => {
  for (const spanType of ["llm", "llm_call", "model_call", "generation", "LLM_CALL", "Generation"]) {
    assert.equal(billingEvidence({ tool: "x", spanType }).kind, "model_call", spanType);
    assert.equal(isModelCall({ spanType }), true, spanType);
    assert.equal(needsReconciliation({ spanType, timedOut: true }), false, spanType);
  }
});

test("tool and unknown span types stay possible writes", () => {
  for (const spanType of ["tool_call", "tool", "function_call", "", undefined]) {
    assert.equal(isModelCall({ spanType }), false, String(spanType));
    assert.equal(needsReconciliation({ spanType, timedOut: true }), true, String(spanType));
  }
});
