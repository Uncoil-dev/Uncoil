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
    export const progressKeyOf = (span) => "span-progress:" + span.spanId;
    export const persistSpans = async (spans) => { for (const span of spans) globalThis.__sent.push({ data: span }); return new Map(); };`,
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
  "@/lib/tinybird": `export const storedRunIds = async () => []; export const getStoredUsage = async () => [];`,
  "@/lib/redis-cache": `
    export const updateString = async (key, ttl, change) => { change(null); };
    export const consumeRateLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });
    export const consumeBatchLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });
    export const getStrings = async (keys) => keys.map(() => null);
    export const claimOnce = async () => { throw new Error("Redis is not set up in this test"); };
    export const extendClaim = async () => undefined;
    export const exchangeStrings = async () => new Map();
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

test("a password in the error message and stack trace of a failed span is hidden", async () => {
  const madeUp = "Zq8Lm3Rt7Xw2Kc9" + "Vb4Nj6Hd1Pf5";
  const failure = `could not reach postgres://admin:${madeUp}@db:5432/app`;
  await exportSpans([
    span({
      spanId: "call",
      parentSpanId: "root",
      attributes: [{ key: "ai.input", value: { stringValue: "hi" } }],
      status: { code: 2, message: failure },
      events: [{ name: "exception", attributes: [{ key: "exception.type", value: { stringValue: failure } }, { key: "exception.stacktrace", value: { stringValue: `Traceback: ${failure}` } }] }],
    }),
  ]);

  const data = g.__sent[0].data;
  assert.equal(data.errorMessage, "could not reach postgres://[REDACTED_USERINFO]@db:5432/app");
  assert.equal(data.stackTrace, `Traceback: ${data.errorMessage}`);
  assert.equal(data.errorType, data.errorMessage);
  assert.ok(!JSON.stringify(g.__sent).includes(madeUp));
});

test("a failed span whose error fields are not text is stored, and so are the others in the request", async () => {
  const input = [{ key: "ai.input", value: { stringValue: "hi" } }];
  const response = await exportSpans([
    span({ spanId: "odd", parentSpanId: "root", attributes: input, status: { code: 2, message: { code: 503 } } }),
    span({ spanId: "fine", parentSpanId: "root", attributes: input }),
  ]);
  assert.equal(response.status, 202);
  assert.equal(g.__sent.length, 2);
  assert.equal(g.__sent[0].data.errorMessage, '{"code":503}');
});
