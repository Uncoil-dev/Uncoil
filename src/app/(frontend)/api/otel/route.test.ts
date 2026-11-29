import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// The route imports path-aliased modules that plain Node cannot resolve. A resolve hook
// stubs the external services (Convex, Inngest, Redis) and maps the other "@/" imports
// to the real source files, so the route's own mapping logic runs unchanged.
const stubs: Record<string, string> = {
  "next/server": `export {};`,
  "convex/_generated/api": `
    export const api = { projects: { getProjectByApiKey: "getProjectByApiKey", isApiKeyPaused: "isApiKeyPaused", markApiKeyUsed: "markApiKeyUsed" } };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      query: async () => ({ _id: "project_1", planTier: "pro", modelPrices: [{ pattern: "gpt-4o", inputPerM: 2.5, outputPerM: 10 }], apiKeyLastUsedAt: Date.now() }),
      mutation: async () => null,
    });`,
  "@/lib/inngest": `
    export const inngest = { send: async (event) => { globalThis.__sent.push(event); } };`,
  "@/lib/redis-cache": `
    export const consumeRateLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });`,
  "@/lib/plan-limits-server": `
    export const planLimitResponse = async () => null;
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

test("a root span without an error is stored as run_end", async () => {
  const response = await exportSpans([
    span({ spanId: "child", parentSpanId: "root", kind: 3, attributes: [{ key: "ai.input", value: { stringValue: "hi" } }] }),
    span({ spanId: "root" }),
  ]);

  assert.equal(response.status, 202);
  assert.deepEqual(g.__sent.map((event) => [event.data.spanId, event.data.spanType]), [
    ["child", "llm_call"],
    ["root", "run_end"],
  ]);
  assert.equal(g.__sent[1].data.createdAt, "2023-11-14T22:13:21.000Z");
});

test("a root span with status code 2 is stored as error", async () => {
  await exportSpans([span({ spanId: "root", status: { code: 2, message: "boom" } })]);

  assert.deepEqual(g.__sent.map((event) => event.data.spanType), ["error"]);
});

test("the request model wins over gen_ai.system in either attribute order", async () => {
  const system = { key: "gen_ai.system", value: { stringValue: "openai" } };
  const model = { key: "gen_ai.request.model", value: { stringValue: "gpt-4o" } };
  const input = { key: "ai.input", value: { stringValue: "hi" } };
  await exportSpans([
    span({ spanId: "a", parentSpanId: "root", kind: 3, attributes: [system, model, input] }),
    span({ spanId: "b", parentSpanId: "root", kind: 3, attributes: [model, system, input] }),
    span({ spanId: "c", parentSpanId: "root", kind: 3, attributes: [system, input] }),
    span({ spanId: "root" }),
  ]);

  assert.deepEqual(g.__sent.slice(0, 3).map((event) => event.data.modelId), ["gpt-4o", "gpt-4o", "openai"]);
});

test("a span with tokens and a priced model gets a cost from the project's prices, unless it reports one", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  const base = [attr("gen_ai.request.model", "gpt-4o"), attr("gen_ai.usage.input_tokens", "1000"), attr("gen_ai.usage.output_tokens", "500"), attr("ai.input", "hi")];
  await exportSpans([
    span({ spanId: "priced", parentSpanId: "root", kind: 3, attributes: base }),
    span({ spanId: "reported", parentSpanId: "root", kind: 3, attributes: [...base, attr("ai.cost.usd", "0.5")] }),
    span({ spanId: "unknown", parentSpanId: "root", kind: 3, attributes: [attr("gen_ai.request.model", "mystery"), attr("gen_ai.usage.input_tokens", "1000"), attr("ai.input", "hi")] }),
  ]);

  assert.deepEqual(g.__sent.map((event) => event.data.costUsd), [0.0075, 0.5, 0]);
});
