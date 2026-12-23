import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// The route imports path-aliased modules that plain Node cannot resolve. A resolve hook
// stubs the external services (Convex, Inngest, Redis, span storage) and maps the other "@/" imports
// to the real source files, so the route's own mapping logic runs unchanged.
const stubs: Record<string, string> = {
  "next/server": `export const after = () => undefined;`,
  "@/lib/span-pipeline": `
    export const MAX_SPANS_PER_WRITE = 50;
    export const persistSpans = async (spans) => { for (const span of spans) globalThis.__sent.push({ data: span }); return new Map(); };`,
  "@/lib/tinybird": `export const getStoredUsage = async () => [];`,
  "@/lib/crash-report": `export const reportHandledError = async () => undefined;`,
  "convex/_generated/api": `
    export const api = { projects: { getProjectByApiKey: "getProjectByApiKey", isApiKeyPaused: "isApiKeyPaused", markApiKeyUsed: "markApiKeyUsed" } };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      query: async () => ({ _id: "project_1", planTier: "pro", apiKeyLastUsedAt: Date.now() }),
      mutation: async () => null,
    });`,
  "@/lib/inngest": `
    export const inngest = { send: async (event) => { globalThis.__sent.push(event); } };`,
  "@/lib/redis-cache": `
    export const consumeRateLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });
    export const consumeBatchLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });
    export const returnRateLimit = async () => undefined;
    export const claimOnce = async () => true;
    export const getStrings = async (keys) => keys.map(() => null);
    export const extendClaim = async () => true;
    export const updateString = async (key, ttl, change) => { change(null); };
    export const releaseClaim = async () => undefined;`,
  "@/lib/plan-limits-server": `
    export const planLimitResponse = async () => null;
    export const refundPlanUsage = async () => {};
    export const recordRateLimitStrike = async () => undefined;`,
};
const srcRoot = new URL("../../../../", import.meta.url).href;
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    if (specifier === "convex/modelPricing") return next(${JSON.stringify(srcRoot)} + "../convex/modelPricing.ts", context);
    if (specifier.startsWith("@/")) return next(${JSON.stringify(srcRoot)} + specifier.slice(2) + ".ts", context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const g = globalThis as unknown as { __sent: { name: string; data: Record<string, unknown> }[] };
const { POST } = await import("./route.ts");

function span(overrides: Record<string, unknown> = {}) {
  return {
    traceId: "trace1",
    spanId: "span1",
    name: "agent",
    kind: 1,
    startTimeUnixNano: "1700000000000000000",
    endTimeUnixNano: "1700000001000000000",
    ...overrides,
  };
}

async function exportSpans(spans: Record<string, unknown>[]) {
  const request = new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans }] }] }),
  });
  return POST(request as never);
}

beforeEach(() => {
  g.__sent = [];
});

test("a span with status code 2 is stored as an error and keeps its type in metadata", async () => {
  const response = await exportSpans([
    span({
      spanId: "call",
      parentSpanId: "root",
      kind: 3,
      attributes: [{ key: "ai.input", value: { stringValue: "hi" } }],
      status: { code: 2, message: "rate limited" },
    }),
  ]);

  assert.equal(response.status, 202);
  assert.equal(g.__sent[0].data.spanType, "error");
  assert.deepEqual(g.__sent[0].data.metadata, { otelSpanType: "llm_call" });
});

test("an exception event supplies the error type, message and stack trace of a failed span", async () => {
  const response = await exportSpans([
    span({
      spanId: "call",
      parentSpanId: "root",
      kind: 3,
      attributes: [{ key: "ai.input", value: { stringValue: "hi" } }],
      status: { code: 2 },
      events: [
        { name: "log", attributes: [{ key: "exception.message", value: { stringValue: "ignored" } }] },
        {
          name: "exception",
          attributes: [
            { key: "exception.type", value: { stringValue: "RateLimitError" } },
            { key: "exception.message", value: { stringValue: "429 too many requests" } },
            { key: "exception.stacktrace", value: { stringValue: "Traceback: boom" } },
          ],
        },
      ],
    }),
  ]);

  assert.equal(response.status, 202);
  const data = g.__sent[0].data;
  assert.equal(data.errorType, "RateLimitError");
  assert.equal(data.errorMessage, "429 too many requests");
  assert.equal(data.stackTrace, "Traceback: boom");
  assert.equal(data.output, "429 too many requests");
});

test("secrets in a failed span's status and exception are hidden before it is stored", async () => {
  const secret = "Vk3mirror" + "Canary81";
  await exportSpans([
    span({
      spanId: "call",
      parentSpanId: "root",
      attributes: [{ key: "ai.input", value: { stringValue: "hi" } }],
      status: { code: 2, message: `order_id 9912345678 refused for jane@example.com, password='${secret}'` },
      events: [{ name: "exception", attributes: [{ key: "exception.stacktrace", value: { stringValue: `login(password='${secret}')` } }] }],
    }),
  ]);
  assert.ok(!JSON.stringify(g.__sent[0].data).includes(secret));
  assert.equal(g.__sent[0].data.errorMessage, "order_id 9912345678 refused for [REDACTED_EMAIL], password='[REDACTED_SECRET]'");
});

test("URL-encoded text in a span's input and attributes is cleaned before it is stored", async () => {
  const secret = "Vk3mirror" + "Canary81";
  const url = `https://a.example/cb?x=${encodeURIComponent(`{"password": "${secret}"}`)}`;
  const kept = "https://a.example/search?q=red%20shoes%2C%20size%2042";
  await exportSpans([
    span({ spanId: "call", parentSpanId: "root", attributes: [{ key: "ai.input", value: { stringValue: `${kept} ${url}` } }, { key: "url.full", value: { stringValue: url } }] }),
  ]);
  const stored = JSON.stringify(g.__sent[0].data);
  assert.ok(!stored.includes(secret), stored);
  assert.ok(stored.includes(kept));
});

test("a full request of hostile text is cleaned in a bounded time", async () => {
  const count = 400;
  for (const part of ["{1token%2B ", "a2026-12-22%2B{, ", "%7B123412342026-12-22-", "password%3Da "]) {
    const value = { stringValue: part.repeat(Math.ceil(1_200_000 / count / 3 / part.length)) };
    const spans = Array.from({ length: count }, (_, i) => span({
      spanId: `s${i}`, parentSpanId: "root", attributes: [{ key: "ai.input", value }, { key: "url.full", value }], status: { code: 2, message: value.stringValue },
    }));
    const start = performance.now();
    const response = await exportSpans(spans);
    const took = performance.now() - start;
    assert.equal(response.status, 202);
    assert.ok(took < 8000, `${part} took ${Math.round(took)}ms`);
  }
});

test("a full request of hostile error text is cleaned in a bounded time", async () => {
  const count = 400;
  for (const part of ["{1token%2B ", "password%3Da ", "a%41 "]) {
    const message = part.repeat(Math.ceil(1_200_000 / count / part.length));
    const spans = Array.from({ length: count }, (_, i) => span({ spanId: `s${i}`, parentSpanId: "root", status: { code: 2, message } }));
    const start = performance.now();
    const response = await exportSpans(spans);
    const took = performance.now() - start;
    assert.equal(response.status, 202);
    assert.ok(took < 8000, `${part} took ${Math.round(took)}ms`);
  }
});

test("status.message wins over the exception message", async () => {
  await exportSpans([
    span({
      spanId: "call",
      parentSpanId: "root",
      attributes: [{ key: "ai.input", value: { stringValue: "hi" } }],
      status: { code: 2, message: "upstream failed" },
      events: [{ name: "exception", attributes: [{ key: "exception.message", value: { stringValue: "inner" } }] }],
    }),
  ]);
  assert.equal(g.__sent[0].data.errorMessage, "upstream failed");
  assert.equal(g.__sent[0].data.errorType, "otel_error");
});
