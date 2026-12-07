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

test("tags are limited to 20 entries of at most 64 characters", () => {
  const base = JSON.parse(
    readFileSync(new URL("../components/marketing/company/code-tabs.tsx", import.meta.url), "utf8").match(
      /api\/ingest[\s\S]*?-d '([^']*)'/,
    )![1],
  );
  const limit = "tags must have at most 20 entries of up to 64 characters";
  const atLimit = validatePayload({ ...base, tags: Array.from({ length: 20 }, () => "a".repeat(64)) });
  assert.ok(atLimit.ok, atLimit.ok ? undefined : atLimit.error);
  const tooMany = validatePayload({ ...base, tags: Array.from({ length: 21 }, () => "a") });
  assert.deepEqual(tooMany.ok ? null : tooMany.error, limit);
  const tooLong = validatePayload({ ...base, tags: ["a".repeat(65)] });
  assert.deepEqual(tooLong.ok ? null : tooLong.error, limit);
});

test("a span without input, output or attachments is told which fields to add", () => {
  const result = validatePayload({
    spanId: "s1",
    runId: "r1",
    spanType: "llm_call",
    createdAt: "2026-01-01T00:00:00Z",
    latencyMs: 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /input, output or attachments/);
    assert.match(result.error, /none was sent/);
  }
});

test("createdAt is stored as a UTC instant so run start and end times order correctly as text", () => {
  const span = { spanId: "s", runId: "r", spanType: "llm", latencyMs: 5, input: "hi" };
  const offset = validatePayload({ ...span, createdAt: "2026-12-07T10:00:00+02:00" });
  assert.ok(offset.ok);
  assert.equal(offset.payload.createdAt, "2026-12-07T08:00:00.000Z");
  const utc = validatePayload({ ...span, createdAt: "2026-12-07T09:00:00Z" });
  assert.ok(utc.ok);
  assert.ok(offset.payload.createdAt < utc.payload.createdAt);
});
