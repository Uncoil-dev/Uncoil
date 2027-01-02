import assert from "node:assert/strict";
import test from "node:test";
import { isModelCall, needsReconciliation, neverSent } from "./delivery-uncertainty.ts";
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

test("a request that was never sent can't have run, and anything less sure still can", () => {
  const tunnel = "Cannot connect to proxy. OSError('Tunnel connection failed: 403 Forbidden')";
  for (const [errorType, errorMessage, why] of [["Error", "connect ECONNREFUSED 127.0.0.1:80", "refused"], ["ConnectionRefusedError", "[Errno 111] Connect call failed ('127.0.0.1', 5432)", "refused"],
    ["ConnectionError", "Failed to establish a new connection: [Errno 111] Connection refused", "refused"], ["TypeError", "fetch failed: connect ECONNREFUSED ::1:80", "refused"],
    ["ConnectionError", "HTTPConnectionPool(host='orders.internal', port=80): Max retries exceeded with url: /orders (Caused by NewConnectionError('<urllib3.connection.HTTPConnection object at 0x7f3a>: Failed to establish a new connection: [Errno 111] Connection refused'))", "refused"], ["ProxyError", tunnel, "proxy"]]) {
    assert.equal(neverSent(errorType, errorMessage), why, errorMessage);
    assert.equal(needsReconciliation({ spanType: "tool", errorType, errorMessage }), false, errorMessage);
  }
  for (const errorMessage of ["HTTP 502: upstream connection refused", "read ECONNRESET, then connect ECONNREFUSED", "timed out, then connection refused", "fetch failed",
    "Payment captured (charge ch_1). Sending receipt failed: connect ECONNREFUSED 10.0.0.5:25", "HTTP 409: order created but webhook failed: Connection refused"]) {
    assert.equal(neverSent(errorMessage), null, errorMessage);
    assert.equal(needsReconciliation({ spanType: "tool", errorMessage }), true, errorMessage);
  }
  assert.equal(neverSent("Invite sent; the recipient refused to connect"), null);
});
