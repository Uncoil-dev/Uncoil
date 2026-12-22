import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validatePayload, withoutFalseRunFailure } from "./ingest-payload.ts";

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

test("metadata over 100 keys is trimmed and marked, not rejected", () => {
  const base = { spanId: "s1", runId: "r1", spanType: "llm", createdAt: "2026-01-01T00:00:00Z", latencyMs: 1, input: "x" };
  const meta = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, i]));
  const exact = validatePayload({ ...base, metadata: meta(100) });
  assert.ok(exact.ok);
  assert.equal(Object.keys(exact.ok ? exact.payload.metadata! : {}).length, 100);
  const result = validatePayload({ ...base, metadata: meta(150) });
  assert.ok(result.ok);
  const kept = result.ok ? result.payload.metadata! : {};
  assert.equal(Object.keys(kept).length, 101);
  assert.equal(kept.k0, 0);
  assert.equal(kept.k99, 99);
  assert.equal(kept.k100, undefined);
  assert.equal(kept["uncoil.metadata_truncated"], 50);
});

test("input nested too deeply to serialize is rejected, not thrown", () => {
  const base = { spanId: "s1", runId: "r1", spanType: "llm", createdAt: "2026-01-01T00:00:00Z", latencyMs: 1 };
  const deep: Record<string, unknown> = {};
  let node = deep;
  for (let i = 0; i < 200_000; i++) {
    const next: Record<string, unknown> = {};
    node.a = next;
    node = next;
  }
  const result = validatePayload({ ...base, input: deep });
  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.error, /nested too deeply/);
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

test("the deploymentId the SDKs send is kept in metadata", () => {
  const span = { spanId: "s", runId: "r", spanType: "llm", createdAt: "2026-01-01T00:00:00Z", latencyMs: 1, input: "x" };
  const kept = validatePayload({ ...span, deploymentId: "deploy-42", metadata: { team: "a" } });
  assert.deepEqual(kept.ok ? kept.payload.metadata : kept.error, { deploymentId: "deploy-42", team: "a" });
  const explicit = validatePayload({ ...span, deploymentId: "deploy-42", metadata: { deploymentId: "from-metadata" } });
  assert.deepEqual(explicit.ok ? explicit.payload.metadata : explicit.error, { deploymentId: "from-metadata" });
  const crowded = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`k${i}`, i]));
  const trimmed = validatePayload({ ...span, deploymentId: "deploy-42", metadata: crowded });
  assert.equal(trimmed.ok ? trimmed.payload.metadata?.deploymentId : trimmed.error, "deploy-42");
  assert.deepEqual(validatePayload({ ...span, deploymentId: "a".repeat(129) }), {
    ok: false,
    error: "deploymentId must be a string of at most 128 characters",
  });
});

test("a failed try from an older SDK ends the run only when no other model is certain to follow", () => {
  const send = (model: string, policy: object | string, extra: object = {}) => {
    const result = validatePayload({
      spanId: "s", runId: "r", spanType: "error", createdAt: "2026-01-01T00:00:05.000Z", latencyMs: 4000, input: "hi", output: "model down", ...extra,
      metadata: { orchestrationError: true, orchestrationModel: model, orchestrationOriginalModel: "a", orchestrationPolicy: typeof policy === "string" ? policy : JSON.stringify(policy) },
    });
    assert.ok(result.ok);
    return withoutFalseRunFailure(result.payload);
  };
  const chain = { enforcementMode: "observe", fallbackChain: ["a", "b"], maxCostPerRun: null };
  const followed = send("a", chain);
  assert.equal(followed.spanType, "llm_call");
  assert.equal(followed.errorType, "Error");
  assert.equal(followed.createdAt, "2026-01-01T00:00:01.000Z");
  const endless = send("a", chain, { latencyMs: 9e15 });
  assert.deepEqual([endless.spanType, endless.createdAt], ["llm_call", "2026-01-01T00:00:05.000Z"], "an impossible duration leaves the time alone");
  assert.equal(send("a", { ...chain, enforcementMode: "enforce" }).spanType, "llm_call");
  assert.equal(send("a", { ...chain, maxCostPerRun: 1 }).spanType, "llm_call");

  assert.equal(send("b", chain).spanType, "error", "last model");
  assert.equal(send("a", { ...chain, fallbackChain: [] }).spanType, "error", "no fallback");
  assert.equal(send("a", { ...chain, enforcementMode: "enforce", maxCostPerRun: 1 }).spanType, "error", "a cap may refuse the next model");
  assert.equal(send("a", "{cut").spanType, "error", "unreadable policy");
  assert.equal(send("a", chain, { errorType: "Error" }).spanType, "error", "newer SDK");
});
