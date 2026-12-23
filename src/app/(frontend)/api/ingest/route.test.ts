import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  project: null as unknown,
  quota: { allowed: true, remaining: 5, retryAfterSeconds: 42 },
  afterResponse: [] as Array<() => unknown>,
  noEvaluators: new Map<string, true>(),
  markUsed: vi.fn(),
  seen: new Set<string>(),
}));

// Outside a Next.js request there is no response to run after, so queue the work and run it by hand.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => { state.afterResponse.push(task); },
}));

vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/convex", () => ({
  getConvexClient: () => ({ query: vi.fn(async () => false), mutation: state.markUsed }),
}));
vi.mock("@/lib/inngest", () => ({ inngest: { send: vi.fn() } }));
import { inngest } from "@/lib/inngest";
vi.mock("@/lib/api-keys", () => ({
  getWrongRegionApiKeyResponse: () => null,
  hashApiKey: (key: string) => `hash:${key}`,
  isUncoilApiKey: (key: string) => key.startsWith("uncoil_sk_live_"),
}));
vi.mock("@/lib/plan-limits-server", () => ({ planLimitResponse: vi.fn(async () => null), refundPlanUsage: vi.fn(async () => {}), recordRateLimitStrike: vi.fn() }));
import { planLimitResponse, refundPlanUsage } from "@/lib/plan-limits-server";
// Redis stand-in for the span de-duplication keys.
vi.mock("@/lib/redis-cache", () => ({
  consumeRateLimit: vi.fn(async () => state.quota),
  claimOnce: vi.fn(async (key: string) => (state.seen.has(key) ? false : (state.seen.add(key), true))),
  releaseClaim: vi.fn(async (key: string) => { state.seen.delete(key); }),
  extendClaim: vi.fn(async () => {}),
  shareRunCost: vi.fn(),
}));
vi.mock("@/lib/ingest-cache", () => ({
  apiKeyProjectCache: new Map(),
  pausedKeyCache: new Map(),
  noEvaluatorsCache: state.noEvaluators,
  cachedProjectForKey: vi.fn(async () => state.project),
}));
vi.mock("@/lib/span-pipeline", () => ({ persistArrivingSpan: vi.fn() }));

import { persistArrivingSpan } from "@/lib/span-pipeline";
import { shareRunCost } from "@/lib/redis-cache";
import { POST } from "./route";

const KEY = "uncoil_sk_live_test";
const span = { spanId: "s1", runId: "r1", spanType: "llm_call", createdAt: new Date().toISOString(), latencyMs: 10, input: "hi" };

function call(body: string, headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  const request = new Request("http://localhost/api/ingest", { method: "POST", body, headers });
  return POST(request as never);
}

describe("POST /api/ingest rejections", () => {
  beforeEach(() => {
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now() };
    state.quota = { allowed: true, remaining: 5, retryAfterSeconds: 42 };
    state.afterResponse = [];
    state.noEvaluators.clear();
    state.seen.clear();
    vi.mocked(inngest.send).mockReset();
    vi.mocked(persistArrivingSpan).mockReset();
  });

  it("413 names the size limit and says to send fewer spans", async () => {
    const res = await call("x".repeat(1024 * 1024 + 1));
    expect(res.status).toBe(413);
    const { error, code, maxBytes } = await res.json();
    expect(error).toMatch(/1 MB/);
    expect(error).toMatch(/fewer spans/);
    expect(code).toBe("payload_too_large");
    expect(maxBytes).toBe(1024 * 1024);
  });

  it("422 says the body must be valid JSON", async () => {
    const res = await call("{not json");
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/must be valid JSON/);
  });

  it("422 says the body must be a JSON object when it is valid JSON of another type", async () => {
    for (const raw of ["null", "[]", "42", '"text"']) {
      const res = await call(raw);
      expect(res.status, raw).toBe(422);
      expect((await res.json()).error).toMatch(/JSON object/);
    }
  });

  it("422 says the body is empty instead of blaming JSON syntax", async () => {
    const res = await call("  ");
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/Empty request body/);
  });

  it("401 points to the API keys page for a missing or unknown key", async () => {
    const missing = await call(JSON.stringify(span), {});
    expect(missing.status).toBe(401);
    expect((await missing.json()).error).toMatch(/API keys page/);

    state.project = null;
    const unknown = await call(JSON.stringify(span));
    expect(unknown.status).toBe(401);
    expect((await unknown.json()).error).toMatch(/API keys page/);
  });

  it("401 names the expected key prefix when the key has a different one", async () => {
    const res = await call(JSON.stringify(span), { authorization: "Bearer sk-abc123" });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toMatch(/start with 'uncoil_sk_live_'/);
  });

  it("429 keeps its code and says when to retry", async () => {
    state.quota = { allowed: false, remaining: 0, retryAfterSeconds: 42 };
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    const body = await res.json();
    expect(body.code).toBe("rate_limit_exceeded");
    expect(body.error).toMatch(/Wait 42 seconds/);
  });

  it.each([[1_209_600, "60"], [20, "20"]])("asks a client over its plan to look again within a minute, with the limit resetting in %i s", async (untilReset, retryAfter) => {
    vi.mocked(planLimitResponse).mockResolvedValueOnce(Response.json(
      { code: "plan_limit_reached", retryAfterSeconds: untilReset },
      { status: 429, headers: { "Retry-After": String(untilReset) } },
    ));
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe(retryAfter);
    expect(await res.json()).toMatchObject({ code: "plan_limit_reached", retryAfterSeconds: untilReset });
    expect(persistArrivingSpan).not.toHaveBeenCalled();
  });

  it("422 names the field when nesting is too deep to serialize instead of a server error", async () => {
    const depth = 100_000;
    const nested = "[".repeat(depth) + "]".repeat(depth);
    const res = await call(`{"spanId":"s1","runId":"r1","spanType":"llm_call","createdAt":"${span.createdAt}","latencyMs":10,"input":${nested}}`);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/input is nested too deeply/);
  });

  it("202 accepts a valid span", async () => {
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(202);
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("stores a span sent twice only once, so a replayed span is not counted again", async () => {
    const first = await call(JSON.stringify(span));
    const again = await call(JSON.stringify(span));
    expect(first.status).toBe(202);
    expect(again.status).toBe(202);
    expect(await again.json()).toMatchObject({ ok: true, spanId: "s1", duplicate: true });
    expect(persistArrivingSpan).toHaveBeenCalledTimes(1);
    // The resend was counted against the plan before it was known to be a duplicate, so the count is given back.
    expect(refundPlanUsage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(refundPlanUsage).mock.calls[0][1]).toBe(1);
  });

  it("stores a retry of a span whose first storage attempt failed", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.mocked(persistArrivingSpan).mockRejectedValueOnce(new Error("storage down"));
    expect((await call(JSON.stringify(span))).status).toBe(503);
    // The span was counted but not stored, so the count is given back before the retry counts it again.
    expect(refundPlanUsage).toHaveBeenCalledTimes(1);
    expect((await call(JSON.stringify(span))).status).toBe(202);
    expect(refundPlanUsage).toHaveBeenCalledTimes(1);
    expect(persistArrivingSpan).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });

  it("stores the span when the de-duplication store is down", async () => {
    const { claimOnce } = await import("@/lib/redis-cache");
    vi.mocked(claimOnce).mockRejectedValueOnce(new Error("redis down"));
    expect((await call(JSON.stringify(span))).status).toBe(202);
    expect(persistArrivingSpan).toHaveBeenCalledTimes(1);
  });

  it("202 reports the rate-limit headroom as numbers", async () => {
    state.quota = { allowed: true, remaining: 57, retryAfterSeconds: 33 };
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(202);
    expect(Number(res.headers.get("X-RateLimit-Limit"))).toBeGreaterThan(57);
    expect(res.headers.get("X-RateLimit-Remaining")).toBe("57");
    expect(res.headers.get("X-RateLimit-Reset")).toBe("33");
  });

  it("prices a step with tokens and no cost from public list prices, marks it, and keeps a known zero", async () => {
    vi.mocked(persistArrivingSpan).mockClear();
    const step = { ...span, modelId: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500 };
    await call(JSON.stringify(step));
    await call(JSON.stringify({ ...step, spanId: "s2", costUsd: 0, metadata: { costKnown: true, costSource: "list" } }));
    const [listed, local] = vi.mocked(persistArrivingSpan).mock.calls.map(([event]) => event);
    expect(listed.costUsd).toBeCloseTo(0.0105);
    expect(listed.metadata).toMatchObject({ costSource: "list" });
    expect(local.costUsd).toBe(0);
    expect(local.metadata).not.toHaveProperty("costSource");
  });

  it("keeps a step whose cost is not a number and marks the cost unknown instead of $0", async () => {
    vi.mocked(persistArrivingSpan).mockClear();
    const manyKeys = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`k${i}`, i]));
    const bodies = [
      { ...span, costUsd: Number.NaN }, // JSON.stringify turns NaN into null, as SDK 0.8.1 does
      { ...span, costUsd: 0, metadata: { ...manyKeys, costUnknown: true } },
      { ...span, costUsd: Number.NaN, modelId: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500 },
      { ...span, costUsd: 0 },
    ];
    for (const [i, body] of bodies.entries()) expect((await call(JSON.stringify({ ...body, spanId: `nan${i}` }))).status).toBe(202);
    const [fromNull, fromMark, priced, zero] = vi.mocked(persistArrivingSpan).mock.calls.map(([event]) => event);
    for (const event of [fromNull, fromMark]) {
      expect(event.costUsd).toBe(0);
      expect(event.metadata).toMatchObject({ costSource: "none" });
    }
    expect(priced.costUsd).toBeCloseTo(0.0105);
    expect(priced.metadata).toMatchObject({ costSource: "list" });
    expect(zero.metadata ?? {}).not.toHaveProperty("costSource");
  });

  it("leaves token totals on a step with no model of its own unmarked, so a priced run is not called partly unknown", async () => {
    vi.mocked(persistArrivingSpan).mockClear();
    const totals = { ...span, spanType: "span", modelId: undefined, inputTokens: 1000, outputTokens: 500, costUsd: 0 };
    await call(JSON.stringify({ ...totals, spanId: "wrapper" }));
    await call(JSON.stringify({ ...totals, spanId: "broken", costUsd: Number.NaN }));
    await call(JSON.stringify({ ...totals, spanId: "call", spanType: "llm_call" }));
    const [wrapper, broken, modelCall] = vi.mocked(persistArrivingSpan).mock.calls.map(([event]) => event);
    expect(wrapper.metadata ?? {}).not.toHaveProperty("costSource");
    expect(broken.metadata).toMatchObject({ costSource: "none" });
    expect(modelCall.metadata).toMatchObject({ costSource: "none" });
  });

  it("prices the cache reads and writes in the SDK's usage object at the cache rates", async () => {
    vi.mocked(persistArrivingSpan).mockClear();
    const usage = { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 100, output_tokens: 500 };
    await call(JSON.stringify({ ...span, modelId: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500, metadata: { usage } }));
    const [[event]] = vi.mocked(persistArrivingSpan).mock.calls;
    expect(event.costUsd).toBeCloseTo((100 * 3 + 800 * 0.3 + 100 * 3.75 + 500 * 15) / 1e6, 10);
  });

  it("charges the long prompt rate on one model call, not on steps that add up several, and never on a saved price", async () => {
    vi.mocked(persistArrivingSpan).mockClear();
    const step = { ...span, spanType: "llm_call", modelId: "gpt-6.3-astra", inputTokens: 300_000, outputTokens: 1000 };
    const usage = { input_tokens: 300_000, output_tokens: 1000 };
    await call(JSON.stringify(step));
    await call(JSON.stringify({ ...step, spanId: "s2", spanType: "run_end", metadata: { usage } }));
    await call(JSON.stringify({ ...step, spanId: "s3", spanType: "run_end" }));
    await call(JSON.stringify({ ...step, spanId: "s4", tags: ["codex"] }));
    await call(JSON.stringify({ ...step, spanId: "s5", metadata: { provider: "mastra" } }));
    await call(JSON.stringify({ ...step, spanId: "s7", tags: ["usage-import"], metadata: { source: "usage-csv" } }));
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now(), modelPrices: [{ pattern: "gpt-6.3-astra", inputPerM: 8, outputPerM: 40 }] };
    await call(JSON.stringify({ ...step, spanId: "s6" }));
    expect(vi.mocked(persistArrivingSpan).mock.calls.map(([event]) => event.costUsd)).toEqual([4.86, 4.86, 2.44, 2.44, 2.44, 2.44, 2.44]);
  });

  it.each([0.25, 0])("keeps what the app's own cost function said about a model call inside a run total (%s)", async (turnCostUsd) => {
    vi.mocked(shareRunCost).mockResolvedValueOnce(turnCostUsd);
    await call(JSON.stringify({ ...span, parentSpanId: "root", modelId: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500, costUsd: 0, metadata: { costInRunTotal: true, costKnown: true, turnCostUsd } }));
    expect(vi.mocked(shareRunCost).mock.lastCall?.[1]).toEqual({ id: "s1", costUsd: turnCostUsd, isTotal: false });
    vi.mocked(shareRunCost).mockClear();
  });

  it("prices a model call inside a run total although it came with a known zero for older servers", async () => {
    vi.mocked(shareRunCost).mockResolvedValueOnce(0.0105);
    await call(JSON.stringify({ ...span, parentSpanId: "root", modelId: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500, costUsd: 0, metadata: { costInRunTotal: true, costKnown: true } }));
    expect(vi.mocked(shareRunCost).mock.lastCall?.[1]).toEqual({ id: "s1", costUsd: expect.closeTo(0.0105), isTotal: false });
    vi.mocked(shareRunCost).mockClear();
  });

  it("stores the shared cost for a run total and the steps it includes, and the sent cost when Redis is down", async () => {
    const step = { ...span, parentSpanId: "root", modelId: "claude-sonnet-4-6", inputTokens: 1000, outputTokens: 500, metadata: { costInRunTotal: true } };
    const total = { ...span, spanId: "root", spanType: "run_end", costUsd: 0.05, metadata: { costKnown: true, costIncludesSteps: true } };
    vi.mocked(shareRunCost).mockResolvedValueOnce(0.0105).mockResolvedValueOnce(0.0395).mockRejectedValueOnce(new Error("no Redis"));
    await call(JSON.stringify(step));
    await call(JSON.stringify(total));
    await call(JSON.stringify({ ...total, runId: "r2", spanId: "root2" }));
    await call(JSON.stringify({ ...span, spanId: "plain" }));
    expect(vi.mocked(persistArrivingSpan).mock.calls.map(([event]) => event.costUsd)).toEqual([0.0105, 0.0395, 0.05, 0]);
    const [first, second] = vi.mocked(shareRunCost).mock.calls;
    expect(first[0]).toBe(second[0]);
    expect(first[1]).toEqual({ id: "s1", costUsd: expect.closeTo(0.0105, 10), isTotal: false });
    expect(second[1]).toEqual({ id: "root", costUsd: 0.05, isTotal: true });
    expect(shareRunCost).toHaveBeenCalledTimes(3);
  });

  it("charges twice for a Claude call in fast mode", async () => {
    vi.mocked(persistArrivingSpan).mockClear();
    const usage = { input_tokens: 100, cache_read_input_tokens: 800, cache_creation_input_tokens: 100, output_tokens: 500 };
    const step = { ...span, modelId: "claude-opus-5-5", inputTokens: 1000, outputTokens: 500 };
    await call(JSON.stringify({ ...step, metadata: { usage: { ...usage, speed: "standard" } } }));
    await call(JSON.stringify({ ...step, spanId: "s2", metadata: { usage: { ...usage, speed: "fast" } } }));
    const [normal, fast] = vi.mocked(persistArrivingSpan).mock.calls.map(([event]) => event.costUsd!);
    expect(normal).toBeCloseTo((100 * 4 + 800 * 0.2 + 100 * 5 + 500 * 20) / 1e6, 10);
    expect(fast).toBeCloseTo(normal * 2, 10);
  });

  it("rejects with 401 when the last-used write reports the key is revoked", async () => {
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: 0 };
    state.markUsed.mockRejectedValueOnce(new Error("Invalid API key"));
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(401);
    expect(inngest.send).not.toHaveBeenCalled();
  });

  it("still accepts the span when the last-used write fails for another reason", async () => {
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: 0 };
    state.markUsed.mockRejectedValueOnce(new Error("Convex unavailable"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(202);
    warn.mockRestore();
  });

  it("202 answers without waiting for the background queue", async () => {
    vi.mocked(inngest.send).mockReturnValue(new Promise(() => {}) as never);
    const res = await call(JSON.stringify(span));
    expect(res.status).toBe(202);
    expect(inngest.send).not.toHaveBeenCalled();

    for (const task of state.afterResponse) void task();
    expect(inngest.send).toHaveBeenCalledWith(expect.objectContaining({ name: "uncoil/span.received" }));
  });

  it("queues the background job with ids and a short error, never the span's input, output or metadata", async () => {
    const longError = "x".repeat(5000);
    await call(JSON.stringify({ ...span, spanType: "error", input: "card 4242", output: "secret", metadata: { email: "a@b.c" }, stackTrace: "at secret()", errorMessage: longError }));
    await Promise.all(state.afterResponse.map((task) => task()));
    const [[event]] = vi.mocked(inngest.send).mock.calls as unknown as [[{ data: Record<string, unknown> }]];
    for (const key of ["input", "output", "attachments", "metadata", "stackTrace", "sessionId", "endUserId", "tags"]) expect(event.data).not.toHaveProperty(key);
    expect(event.data).toMatchObject({ spanId: "s1", runId: "r1", projectDocId: "p1", spanType: "error", persisted: true });
    expect(String(event.data.errorMessage).length).toBeLessThanOrEqual(2000);
  });

  it("skips the background job for a project known to have no evaluators, unless the span is an error", async () => {
    state.noEvaluators.set("p1", true);
    await call(JSON.stringify(span));
    await Promise.all(state.afterResponse.map((task) => task()));
    expect(inngest.send).not.toHaveBeenCalled();

    await call(JSON.stringify({ ...span, spanId: "s2", spanType: "error" }));
    await Promise.all(state.afterResponse.map((task) => task()));
    expect(inngest.send).toHaveBeenCalledTimes(1);
  });

  it("skips the background job when the key lookup says the project has no online evaluators", async () => {
    state.project = { ...(state.project as object), hasOnlineEvaluators: false };
    await call(JSON.stringify(span));
    await Promise.all(state.afterResponse.map((task) => task()));
    expect(inngest.send).not.toHaveBeenCalled();

    await call(JSON.stringify({ ...span, spanId: "s2", spanType: "error" }));
    await Promise.all(state.afterResponse.map((task) => task()));
    expect(inngest.send).toHaveBeenCalledTimes(1);
  });

  it("queues the background job while it is not yet known whether the project has evaluators", async () => {
    await call(JSON.stringify(span));
    await Promise.all(state.afterResponse.map((task) => task()));
    expect(inngest.send).toHaveBeenCalledTimes(1);
  });

  it("sends X-Request-Id on errors and echoes a sane incoming id", async () => {
    const generated = await call(JSON.stringify(span), {});
    expect(generated.status).toBe(401);
    expect(generated.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/);

    const echoed = await call(JSON.stringify(span), { authorization: `Bearer ${KEY}`, "x-request-id": "req_abc-123" });
    expect(echoed.headers.get("X-Request-Id")).toBe("req_abc-123");

    const junk = await call(JSON.stringify(span), { authorization: `Bearer ${KEY}`, "x-request-id": "<script>bad id</script>" });
    expect(junk.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/);
  });
});

it("masks the error text of a failed try from an older SDK", async () => {
  state.seen.clear();
  vi.mocked(persistArrivingSpan).mockReset();
  const failedTry = {
    ...span, spanType: "error", output: "no quota for ann@example.com",
    metadata: { orchestrationError: true, orchestrationModel: "a", orchestrationOriginalModel: "a", orchestrationPolicy: JSON.stringify({ enforcementMode: "observe", fallbackChain: ["b"] }) },
  };
  for (const [redactionEnabled, text] of [[true, "no quota for [REDACTED_EMAIL]"], [false, "no quota for ann@example.com"]] as const) {
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now(), redactionEnabled };
    expect((await call(JSON.stringify({ ...failedTry, spanId: `try-${redactionEnabled}` }))).status).toBe(202);
    expect(vi.mocked(persistArrivingSpan).mock.lastCall![0]).toMatchObject({ spanType: "llm_call", output: text, errorMessage: text });
  }
});

it("masks deeply nested metadata before persistence and honors disabled redaction", async () => {
  state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now() };
  state.seen.clear();
  vi.mocked(persistArrivingSpan).mockReset();
  let metadata: unknown = { message: "fixture" + "@example.com", credential: "uncoil_sk_" + "eu_abcdefghijk" };
  for (let i = 0; i < 5; i++) metadata = { items: [metadata] };
  const body = JSON.stringify({ ...span, metadata });
  expect((await call(body)).status).toBe(202);
  const event = vi.mocked(persistArrivingSpan).mock.calls[0][0];
  expect(JSON.stringify(event.metadata)).not.toContain("fixture" + "@example.com");
  expect(JSON.stringify(event.metadata)).not.toContain("uncoil_sk_" + "eu_abcdefghijk");
  state.seen.clear();
  state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now(), redactionEnabled: false };
  await call(body);
  expect(vi.mocked(persistArrivingSpan).mock.calls[1][0].metadata).toEqual(metadata);
});

it("masks URL-encoded text in input, output, attachments and metadata before persistence", async () => {
  const secret = "Vk3mirror" + "Canary81";
  const url = `https://a.example/cb?x=${encodeURIComponent(`{"password": "${secret}"}`)}`;
  const kept = "https://a.example/search?q=red%20shoes%2C%20size%2042";
  const sent = { input: { url, kept }, output: `log: ${url}`, attachments: [{ url }], metadata: { http: { url, kept } } };
  for (const redactionEnabled of [true, false]) {
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now(), redactionEnabled };
    state.seen.clear();
    vi.mocked(persistArrivingSpan).mockReset();
    vi.mocked(inngest.send).mockReset();
    expect((await call(JSON.stringify({ ...span, ...sent }))).status).toBe(202);
    const stored = JSON.stringify([vi.mocked(persistArrivingSpan).mock.calls, vi.mocked(inngest.send).mock.calls]);
    expect(stored.includes(secret)).toBe(!redactionEnabled);
    expect(stored).toContain(kept);
  }
});

it("masks the error message and stack trace before persistence and honors disabled redaction", async () => {
  const secret = "Vk3mirror" + "Canary81";
  const error = { errorType: "http_401", errorMessage: `order_id 9912345678 refused, password='${secret}'`, stackTrace: `login(password='${secret}')` };
  for (const sent of [error, { metadata: error }]) {
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now() };
    state.seen.clear();
    vi.mocked(persistArrivingSpan).mockReset();
    vi.mocked(inngest.send).mockReset();
    const body = JSON.stringify({ ...span, spanType: "error", ...sent });
    expect((await call(body)).status).toBe(202);
    expect(vi.mocked(persistArrivingSpan).mock.calls[0][0]).toMatchObject({
      errorType: "http_401", errorMessage: "order_id 9912345678 refused, password='[REDACTED_SECRET]'", stackTrace: "login(password='[REDACTED_SECRET]')",
    });
    expect(JSON.stringify([vi.mocked(persistArrivingSpan).mock.calls, vi.mocked(inngest.send).mock.calls])).not.toContain(secret);
    state.seen.clear();
    state.project = { _id: "p1", planTier: "pro", apiKeyLastUsedAt: Date.now(), redactionEnabled: false };
    await call(body);
    expect(vi.mocked(persistArrivingSpan).mock.calls[1][0]).toMatchObject(error);
  }
});
