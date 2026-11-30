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

test("span, run and parent ids must be 1 to 200 characters", () => {
  const base = { spanId: "s1", runId: "r1", spanType: "llm", createdAt: "2026-01-01T00:00:00Z", latencyMs: 1, input: "x" };
  assert.ok(validatePayload({ ...base, spanId: crypto.randomUUID(), runId: "a".repeat(200) }).ok);
  assert.deepEqual(validatePayload({ ...base, runId: "" }), { ok: false, error: "runId must be 1 to 200 characters" });
  assert.deepEqual(validatePayload({ ...base, spanId: "" }), { ok: false, error: "spanId must be 1 to 200 characters" });
  assert.deepEqual(validatePayload({ ...base, runId: "a".repeat(201) }), {
    ok: false,
    error: "runId must be 1 to 200 characters",
  });
  assert.deepEqual(validatePayload({ ...base, parentSpanId: "a".repeat(201) }), {
    ok: false,
    error: "parentSpanId must be at most 200 characters",
  });
});
