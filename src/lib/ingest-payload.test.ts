import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validatePayload } from "./ingest-payload.ts";

test("the HTTP snippet on the site posts a span that ingest accepts", () => {
  const source = readFileSync(new URL("../components/marketing/company/code-tabs.tsx", import.meta.url), "utf8");
  const body = source.match(/api\/ingest[\s\S]*?-d '([^']*)'/)?.[1];
  assert.ok(body, "HTTP snippet body not found");
  const result = validatePayload(JSON.parse(body));
  assert.ok(result.ok, result.ok ? undefined : result.error);
});

test("non-finite and negative numbers are rejected", () => {
  const span = { spanId: "s", runId: "r", spanType: "llm", createdAt: "2026-01-01T00:00:00.000Z", latencyMs: 5, input: "hi" };
  assert.equal(validatePayload({ ...span, latencyMs: Infinity }).ok, false);
  assert.equal(validatePayload({ ...span, inputTokens: Infinity }).ok, false);
  assert.equal(validatePayload({ ...span, costUsd: -0.01 }).ok, false);
  assert.equal(validatePayload({ ...span, costUsd: Infinity }).ok, false);
  assert.equal(validatePayload({ ...span, costUsd: 0 }).ok, true);
});
