import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";
import { gzipSync } from "node:zlib";

// The route imports path-aliased modules that plain Node cannot resolve. A resolve hook
// stubs the external services (Convex, Inngest, Redis, span storage) and maps the other "@/" imports
// to the real source files, so the route's own mapping logic runs unchanged.
const stubs: Record<string, string> = {
  "next/server": `
    export const after = (task) => { globalThis.__after.push(Promise.resolve().then(task)); };`,
  "convex/_generated/api": `
    export const api = { projects: { getProjectByApiKey: "getProjectByApiKey", isApiKeyPaused: "isApiKeyPaused", markApiKeyUsed: "markApiKeyUsed" }, alerts: { createFromServer: "createFromServer" } };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      query: async () => { if (globalThis.__lookupDown) throw new Error("Convex is down"); return { _id: "project_1", planTier: "pro", modelPrices: [{ pattern: "gpt-4o", inputPerM: 2.5, outputPerM: 10 }], apiKeyLastUsedAt: Date.now(), ...globalThis.__project }; },
      mutation: async (name, args) => { if (name === "createFromServer") globalThis.__alerts.push(args); return null; },
    });`,
  "@/lib/inngest": `
    export const inngest = {
      send: async (event) => {
        if (globalThis.__queueDown) throw new Error("queue down");
        globalThis.__queued.push(event);
      },
    };`,
  "@/lib/span-pipeline": `
    export const MAX_SPANS_PER_WRITE = 3;
    export const progressKeyOf = (span) => "span-progress:" + span.spanId;
    export const persistSpans = async (spans) => {
      globalThis.__inFlight++;
      globalThis.__maxInFlight = Math.max(globalThis.__maxInFlight, globalThis.__inFlight);
      globalThis.__groups.push(spans.length);
      await new Promise((resolve) => setTimeout(resolve, 1));
      globalThis.__inFlight--;
      if (spans.some((span) => span.spanId.startsWith("storefail"))) throw new Error("ClickHouse down");
      for (const span of spans) globalThis.__sent.push({ data: span });
      return new Map();
    };`,
  "@/lib/tinybird": `export const storedRunIds = async () => globalThis.__stored ?? []; export const getStoredUsage = async () => [];`,
  "@/lib/crash-report": `
    export const reportHandledError = async (where) => { globalThis.__reported.push(where); };`,
  "@/lib/redis-cache": `
    export const consumeRateLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });
    export const consumeBatchLimit = async () => ({ allowed: true, remaining: 100, retryAfterSeconds: 0 });
    export const getStrings = async (keys) => keys.map((key) => globalThis.__strings.get(key) ?? (globalThis.__claims.has(key) ? "1" : null));
    export const claimOnce = async (key) => {
      if (globalThis.__claims.has(key)) return false;
      globalThis.__claims.add(key);
      return true;
    };
    export const extendClaim = async () => undefined;
    export const exchangeStrings = async (entries, keys) => {
      if (globalThis.__exchangeDown) throw new Error("Redis is down");
      for (const [key, value] of entries) globalThis.__strings.set(key, value);
      return new Map(keys.flatMap((key) => globalThis.__strings.has(key) ? [[key, globalThis.__strings.get(key)]] : []));
    };
    export const updateString = async (key, ttl, change) => {
      if (globalThis.__cacheDown) throw new Error("Redis is down");
      globalThis.__strings.set(key, change(globalThis.__strings.get(key) ?? null));
    };
    export const releaseClaim = async (key) => { globalThis.__claims.delete(key); };`,
  "@/lib/plan-limits-server": `
    export const planLimitResponse = async (project, spans) => { globalThis.__counted.push(spans); return null; };
    export const refundPlanUsage = async (project, spans) => { globalThis.__refunded.push(spans); };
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
type Event = { name?: string; data: Record<string, unknown> };
const g = globalThis as unknown as {
  __sent: Event[]; __queued: Event[]; __after: Promise<unknown>[]; __reported: string[]; __claims: Set<string>;
  __project: Record<string, unknown>; __queueDown: boolean; __inFlight: number; __maxInFlight: number; __refunded: number[]; __counted: number[]; __groups: number[];
  __strings: Map<string, string>; __cacheDown: boolean; __exchangeDown?: boolean; __stored?: string[]; __lookupDown?: boolean; __alerts: Record<string, unknown>[];
};
const { POST } = await import("./route.ts");
const { classifyRun } = await import("../../../../lib/failure-types.ts");
const { endingFailure } = await import("../../../../lib/ending-failure.ts");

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

async function exportSpans(spans: Record<string, unknown>[], apiKey = "uncoil_sk_live_eu_test", scope?: string) {
  const request = new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ scope: { name: scope }, spans }] }] }),
  });
  return POST(request as never);
}

beforeEach(() => {
  g.__sent = [];
  g.__queued = [];
  g.__alerts = [];
  g.__after = [];
  g.__reported = [];
  g.__claims = new Set();
  g.__strings = new Map();
  g.__cacheDown = false;
  g.__project = {};
  g.__queueDown = false;
  g.__inFlight = 0;
  g.__maxInFlight = 0;
  g.__refunded = [];
  g.__counted = [];
  g.__groups = [];
});

test("spans of separate runs are stored together before the export is answered", async () => {
  const response = await exportSpans([
    span({ traceId: "t1", spanId: "a" }), span({ traceId: "t2", spanId: "b" }), span({ traceId: "t3", spanId: "c" }),
  ]);

  assert.deepEqual(await response.json(), { ok: true, accepted: 3, failed: 0 });
  assert.deepEqual(g.__groups, [3]);
  assert.deepEqual(g.__sent.map((event) => event.data.spanId).sort(), ["a", "b", "c"]);
  // Every span was stored, so nothing is given back to the plan count.
  assert.deepEqual(g.__refunded, [0]);
  await Promise.all(g.__after);
  assert.ok(g.__queued.length > 0);
  // The queue keeps its own history, so follow-up events carry ids only, never the span text.
  for (const event of g.__queued) {
    assert.equal(event.data.persisted, true);
    assert.equal("input" in event.data || "output" in event.data || "metadata" in event.data, false);
  }
});

test("an export is stored in groups, one after another", async () => {
  const input = [{ key: "ai.input", value: { stringValue: "hi" } }];
  await exportSpans(["a", "b", "c", "d", "e", "f", "g"].map((spanId) => span({ spanId, parentSpanId: "root", attributes: input })));

  assert.deepEqual(g.__groups, [3, 3, 1]);
  assert.equal(g.__maxInFlight, 1);
  assert.deepEqual(g.__sent.map((event) => event.data.spanId), ["a", "b", "c", "d", "e", "f", "g"]);
});

test("with the background queue down, the spans are still stored and the export is accepted", async () => {
  g.__queueDown = true;
  const response = await exportSpans([span({ spanId: "ok" }), span({ spanId: "boom", status: { code: 2, message: "boom" } })]);

  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { ok: true, accepted: 2, failed: 0 });
  assert.deepEqual(g.__sent.map((event) => event.data.spanId), ["ok", "boom"]);
  await Promise.all(g.__after);
  assert.equal(g.__queued.length, 0);
  assert.match(g.__reported.join(), /follow-up queue \(2 of 2 spans\)/);
  // Nothing sends the alert of the failed run later, so it is recorded without the queue.
  assert.deepEqual(g.__alerts.map(({ runId, type, message }) => [runId, type, message]), [["otel_trace1", "run_failed", "otel_error: boom"]]);
});

test("when the key cannot be looked up the export gets a 503, because exporters drop it after a 500", async () => {
  g.__lookupDown = true;
  const response = await exportSpans([span()], "uncoil_sk_live_eu_lookup_down").finally(() => { g.__lookupDown = false; });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "5");
  assert.equal((await exportSpans([span()], "uncoil_sk_live_eu_lookup_down")).status, 202);
});

test("when storage fails the export gets a 503 so the exporter retries, and the retry skips spans already stored", async () => {
  const kept = ["kept", "kept2", "kept3"].map((spanId) => span({ spanId }));
  const response = await exportSpans([...kept, span({ spanId: "storefail" })]);

  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "5");
  assert.equal((await response.json()).code, "storage_unavailable");
  assert.deepEqual(g.__reported, ["POST /api/otel span storage"]);
  // The stored span is skipped on the retry, so its follow-up work is queued with the 503.
  await Promise.all(g.__after);
  assert.deepEqual(g.__queued.map((event) => [event.data.spanId, event.data.persisted]), [["kept", true], ["kept2", true], ["kept3", true]]);

  const retry = await exportSpans([...kept, span({ spanId: "fixed" })]);
  assert.deepEqual(await retry.json(), { ok: true, accepted: 4, failed: 0 });
  assert.deepEqual(g.__sent.map((event) => event.data.spanId), ["kept", "kept2", "kept3", "fixed"]);
  // Each stored span counts once against the plan: the failed span is given back on the 503, the resent ones on the retry.
  assert.deepEqual(g.__refunded, [1, 3]);
});

test("projects without online evaluators only queue error spans for follow-up", async () => {
  g.__project = { hasOnlineEvaluators: false };
  // A key of its own, so the project is not served from the route's key cache.
  await exportSpans([span({ spanId: "fine" }), span({ spanId: "bad", status: { code: 2 } })], "uncoil_sk_live_eu_no_evaluators");
  await Promise.all(g.__after);

  assert.deepEqual(g.__queued.map((event) => event.data.spanId), ["bad"]);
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
  assert.equal(g.__sent[1].data.createdAt, "2023-11-14T22:13:20.000Z");
});

test("a root span with status code 2 is stored as error", async () => {
  await exportSpans([span({ spanId: "root", status: { code: 2, message: "boom" } })]);

  assert.deepEqual(g.__sent.map((event) => event.data.spanType), ["error"]);
});

test("a failed step's error keeps its reason and order number, without the secret in it", async () => {
  const madeUp = "Vk3mirror" + "Canary81";
  await exportSpans([span({ spanId: "root", status: { code: 2, message: `order 1766412345 refused: {'password': '${madeUp}'}` } })]);

  assert.equal(g.__sent[0].data.errorMessage, "order 1766412345 refused: {'password': '[REDACTED_SECRET]'}");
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

test("token totals on a span with no model of its own are not marked as an unknown cost", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  const tokens = [attr("gen_ai.usage.input_tokens", "1000"), attr("gen_ai.usage.output_tokens", "500"), attr("ai.input", "hi")];
  await exportSpans([
    span({ spanId: "agent", parentSpanId: "root", attributes: [attr("gen_ai.operation.name", "invoke_agent"), ...tokens] }),
    span({ spanId: "provider", parentSpanId: "root", attributes: [attr("gen_ai.system", "openai"), ...tokens] }),
    span({ spanId: "model", parentSpanId: "root", kind: 3, attributes: [attr("gen_ai.request.model", "mystery"), ...tokens] }),
    span({ spanId: "unnamed", parentSpanId: "root", kind: 3, attributes: [attr("gen_ai.system", "openai"), ...tokens] }),
  ]);

  assert.deepEqual(g.__sent.map((event) => (event.data.metadata as Record<string, unknown>).costSource), [undefined, undefined, "none", "none"]);
});

test("cache reads and writes on a span are priced at the cache rates", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  await exportSpans([
    span({ spanId: "cached", parentSpanId: "root", kind: 3, attributes: [attr("gen_ai.request.model", "claude-sonnet-4-6"), attr("gen_ai.usage.input_tokens", "1000"), attr("gen_ai.usage.cache_read.input_tokens", "800"), attr("gen_ai.usage.cache_creation.input_tokens", "100"), attr("gen_ai.usage.output_tokens", "500"), attr("ai.input", "hi")] }),
  ]);

  const [cached] = g.__sent.map((event) => event.data);
  assert.equal(cached.costUsd, (100 * 3 + 800 * 0.3 + 100 * 3.75 + 500 * 15) / 1e6);
});

test("the long prompt rate covers single model calls, not agent steps that add up several", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  const base = [attr("gen_ai.request.model", "claude-haiku-5-5"), attr("gen_ai.usage.input_tokens", "200000"), attr("ai.input", "hi")];
  await exportSpans([
    span({ spanId: "call", parentSpanId: "root", kind: 3, attributes: base }),
    span({ spanId: "chat", parentSpanId: "root", kind: 1, attributes: [...base, attr("gen_ai.operation.name", "chat")] }),
    span({ spanId: "agent", parentSpanId: "root", kind: 3, attributes: [...base, attr("gen_ai.operation.name", "invoke_agent")] }),
    span({ spanId: "generate", parentSpanId: "root", kind: 1, attributes: [...base, attr("ai.operationId", "ai.generateText")] }),
    span({ spanId: "generate-call", parentSpanId: "root", kind: 1, attributes: [...base, attr("ai.operationId", "ai.generateText.doGenerate")] }),
  ]);

  assert.deepEqual(g.__sent.map((event) => event.data.costUsd), [0.1, 0.1, 0.02, 0.02, 0.1]);
});

test("a span is priced at the list price from when it started", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  const attributes = [attr("gen_ai.request.model", "gemini-3.8-flash"), attr("gen_ai.usage.input_tokens", "1000"), attr("gen_ai.usage.output_tokens", "1000"), attr("ai.input", "hi")];
  const nano = (at: string) => `${Date.parse(at)}000000`;
  await exportSpans([
    span({ spanId: "old", parentSpanId: "root", kind: 3, attributes, startTimeUnixNano: nano("2027-01-01T07:59:59Z"), endTimeUnixNano: nano("2027-01-01T08:00:05Z") }),
    span({ spanId: "new", parentSpanId: "root", kind: 3, attributes, startTimeUnixNano: nano("2027-01-01T08:00:00Z"), endTimeUnixNano: nano("2027-01-01T08:00:05Z") }),
  ]);
  assert.deepEqual(g.__sent.map((event) => event.data.costUsd), [0.0045, 0.009]);
});

test("a span for a model the project has no price for is priced from public list prices and marked as such", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  await exportSpans([
    span({ spanId: "listed", parentSpanId: "root", kind: 3, attributes: [attr("gen_ai.request.model", "claude-sonnet-4-6"), attr("gen_ai.usage.input_tokens", "1000"), attr("gen_ai.usage.output_tokens", "500"), attr("ai.input", "hi")] }),
  ]);

  const [listed] = g.__sent.map((event) => event.data);
  assert.equal(listed.costUsd, 0.0105);
  assert.equal((listed.metadata as Record<string, unknown>).costSource, "list");

  g.__sent = [];
  await exportSpans([
    span({ spanId: "local", parentSpanId: "root", kind: 3, attributes: [attr("gen_ai.request.model", "claude-sonnet-4-6"), attr("gen_ai.usage.input_tokens", "1000"), attr("costKnown", "true"), attr("ai.cost.usd", "0"), attr("costSource", "list"), attr("ai.input", "hi")] }),
  ]);
  const [local] = g.__sent.map((event) => event.data);
  assert.equal(local.costUsd, 0);
  assert.equal((local.metadata as Record<string, unknown>).costSource, undefined);
});

test("OpenInference attributes are read as model, tokens, input, output, tool and span type", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  await exportSpans([
    span({ spanId: "llm", parentSpanId: "root", attributes: [attr("openinference.span.kind", "LLM"), attr("llm.model_name", "gpt-4o"), attr("llm.token_count.prompt", "1000"), attr("llm.token_count.completion", "500"), attr("input.value", "hi"), attr("output.value", "hello")] }),
    span({ spanId: "tool", parentSpanId: "root", attributes: [attr("openinference.span.kind", "TOOL"), attr("tool.name", "search"), attr("input.value", "q")] }),
  ]);

  const [llm, tool] = g.__sent.map((event) => event.data);
  assert.deepEqual([llm.spanType, llm.modelId, llm.costUsd, llm.input, llm.output], ["llm_call", "gpt-4o", 0.0075, "hi", "hello"]);
  assert.deepEqual([tool.spanType, tool.toolName], ["tool_call", "search"]);
});

test("indexed OpenInference and OpenLLMetry message attributes become input, output and tool calls", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  await exportSpans([
    span({ spanId: "oi", parentSpanId: "root", attributes: [attr("openinference.span.kind", "LLM"), attr("llm.model_name", "gpt-4o"), attr("llm.input_messages.1.message.content", "hi"), attr("llm.input_messages.1.message.role", "user"), attr("llm.input_messages.0.message.content", "be brief"), attr("llm.input_messages.0.message.role", "system"), attr("llm.output_messages.0.message.content", "hello")] }),
    span({ spanId: "calls", parentSpanId: "root", attributes: [attr("openinference.span.kind", "LLM"), attr("llm.input_messages.0.message.content", "weather?"), attr("llm.output_messages.0.message.tool_calls.0.tool_call.function.name", "get_weather"), attr("llm.output_messages.0.message.tool_calls.0.tool_call.function.arguments", "{\"city\":\"Oslo\"}")] }),
    span({ spanId: "tl", parentSpanId: "root", attributes: [attr("gen_ai.request.model", "gpt-4o"), attr("gen_ai.prompt.0.role", "user"), attr("gen_ai.prompt.0.content", "ping"), attr("gen_ai.completion.0.content", "pong")] }),
    span({ spanId: "task", parentSpanId: "root", attributes: [attr("traceloop.span.kind", "task"), attr("traceloop.entity.input", "in"), attr("traceloop.entity.output", "out")] }),
  ]);

  const [oi, calls, tl, task] = g.__sent.map((event) => event.data);
  assert.equal(oi.input, JSON.stringify([{ role: "system", content: "be brief" }, { role: "user", content: "hi" }]));
  assert.equal(oi.output, "hello");
  assert.equal(calls.output, 'get_weather({"city":"Oslo"})');
  assert.deepEqual([tl.input, tl.output], ["ping", "pong"]);
  assert.deepEqual([task.input, task.output, task.spanType], ["in", "out", "internal"]);
  assert.equal((oi.metadata as Record<string, unknown>)["llm.input_messages.0.message.content"], undefined);
});

test("provider-reported cost attributes set the span cost and cache token attributes stay in metadata", async () => {
  const attr = (key: string, value: string) => ({ key, value: { stringValue: value } });
  const base = [attr("gen_ai.request.model", "gpt-4o"), attr("gen_ai.usage.input_tokens", "1000"), attr("ai.input", "hi")];
  await exportSpans([
    span({ spanId: "a", parentSpanId: "root", kind: 3, attributes: [...base, attr("llm.cost.total", "0.25"), attr("gen_ai.usage.cache_read_input_tokens", "800")] }),
    span({ spanId: "b", parentSpanId: "root", kind: 3, attributes: [...base, attr("gen_ai.usage.cost", "0.5")] }),
    span({ spanId: "c", parentSpanId: "root", kind: 3, attributes: [...base, attr("llm.usage.total_cost", "0.75")] }),
  ]);

  assert.deepEqual(g.__sent.map((event) => event.data.costUsd), [0.25, 0.5, 0.75]);
  assert.equal((g.__sent[0].data.metadata as Record<string, unknown>)["gen_ai.usage.cache_read_input_tokens"], "800");
});

test("a LiteLLM proxy span is kept, with its messages, tokens and LiteLLM's own cost", async () => {
  // Attribute names and values as LiteLLM's "otel" callback exports them for one chat completion.
  const attr = (key: string, value: Record<string, unknown>) => ({ key, value });
  await exportSpans([
    span({
      spanId: "litellm",
      name: "litellm_request",
      attributes: [
        attr("gen_ai.request.model", { stringValue: "gpt-4o-mini" }),
        attr("gen_ai.system", { stringValue: "openai" }),
        attr("gen_ai.usage.input_tokens", { intValue: 10 }),
        attr("gen_ai.usage.output_tokens", { intValue: 20 }),
        attr("gen_ai.cost.total_cost", { doubleValue: 0.0000135 }),
        attr("gen_ai.input.messages", { stringValue: '[{"role": "system", "parts": [{"type": "text", "content": "Be brief."}]}, {"role": "user", "parts": [{"type": "text", "content": "Say hi"}]}]' }),
        attr("gen_ai.output.messages", { stringValue: '[{"role": "assistant", "parts": [{"type": "text", "content": "Hello there"}], "finish_reason": "stop"}]' }),
      ],
    }),
  ]);

  const [sent] = g.__sent.map((event) => event.data);
  assert.equal(sent.modelId, "gpt-4o-mini");
  assert.equal(sent.inputTokens, 10);
  assert.equal(sent.outputTokens, 20);
  assert.equal(sent.costUsd, 0.0000135);
  assert.equal(sent.input, JSON.stringify([{ role: "system", content: "Be brief." }, { role: "user", content: "Say hi" }]));
  assert.equal(sent.output, "Hello there");
});

// Names, kinds and attributes as LiteLLM 1.115 exports them for one web request to its proxy.
function proxyRequest(traceId: string, method: string, route: string, extra: Record<string, unknown>[] = []) {
  const attr = (key: string, stringValue: string) => ({ key, value: { stringValue } });
  return [
    span({ traceId, spanId: `${traceId}-endpoint`, parentSpanId: `${traceId}-root`, name: "fastapi.endpoint", attributes: [attr("code.function.name", "litellm.proxy.proxy_server.endpoint")] }),
    ...extra.map((step) => span({ traceId, parentSpanId: `${traceId}-root`, ...step })),
    span({ traceId, spanId: `${traceId}-root`, name: `${method} ${route}`, kind: 2, attributes: [
      attr("http.request.method", method), attr("url.path", route), attr("http.route", route), { key: "http.response.status_code", value: { intValue: 200 } },
    ] }),
  ];
}

test("health checks of a LiteLLM proxy are not runs and take no room, also when the check fails", async () => {
  const probes = ["/health/liveliness", "/health/liveness", "/health/readiness"].flatMap((route, index) => proxyRequest(`probe${index}`, "GET", route));
  const failed = proxyRequest("probe-failed", "GET", "/health/readiness").map((step) => ({ ...step, status: { code: 2 } }));
  const response = await exportSpans([...probes, ...failed, ...proxyRequest("probe-head", "HEAD", "/health/readiness")]);
  assert.equal(response.status, 202);
  assert.deepEqual(g.__sent, []);
  assert.deepEqual(g.__counted, [0]);
});

test("requests that only look like health checks are kept", async () => {
  const model = { spanId: "chat", name: "chat", attributes: [{ key: "gen_ai.request.model", value: { stringValue: "gpt-4o" } }, { key: "gen_ai.prompt", value: { stringValue: "hi" } }] };
  await exportSpans([
    ...proxyRequest("probe", "GET", "/health/liveliness"),
    ...proxyRequest("call", "POST", "/v1/chat/completions", [{ ...model, spanId: "call-chat" }]),
    // Asking LiteLLM to test its models sends real, paid model calls.
    ...proxyRequest("model-test", "GET", "/health", [{ ...model, spanId: "model-test-chat" }]),
    ...proxyRequest("agent", "GET", "/health/readiness", [{ ...model, spanId: "agent-chat" }]),
    ...proxyRequest("posted", "POST", "/health/readiness"),
    ...proxyRequest("patients", "GET", "/api/health/readiness"),
    span({ traceId: "named", spanId: "named-root", name: "GET /health/liveliness" }),
  ]);
  const runs = [...new Set(g.__sent.map((event) => event.data.runId))].sort();
  assert.deepEqual(runs, ["agent", "call", "model-test", "named", "patients", "posted"].map((id) => `otel_${id}`));
});

test("health checks of another service are kept", async () => {
  const check = (traceId: string, step: Record<string, unknown>) => [
    span({ traceId, spanId: `${traceId}-step`, parentSpanId: `${traceId}-root`, ...step }),
    span({ traceId, spanId: `${traceId}-root`, name: "GET /health/readiness", kind: 2, attributes: [
      { key: "http.request.method", value: { stringValue: "GET" } }, { key: "http.route", value: { stringValue: "/health/readiness" } },
    ] }),
  ];
  await exportSpans([
    ...check("database", { name: "SELECT 1", status: { code: 2, message: "connection refused" }, attributes: [{ key: "db.system", value: { stringValue: "postgresql" } }] }),
    ...check("own-names", { name: "warm up", attributes: [{ key: "acme.step", value: { stringValue: "index" } }, { key: "code.function.name", value: { stringValue: "acme.health.warm_up" } }] }),
    ...check("events-only", { name: "chat", events: [{ name: "gen_ai.user.message", timeUnixNano: "1700000000000000000", attributes: [{ key: "content", value: { stringValue: "hi" } }] }] }),
  ]);
  const runs = [...new Set(g.__sent.map((event) => event.data.runId))].sort();
  assert.deepEqual(runs, ["otel_database", "otel_events-only", "otel_own-names"]);
});

test("a JSON body that is not an object gets a 422 instead of a server error", async () => {
  for (const rawBody of ["null", "[]", "42"]) {
    const request = new Request("https://uncoil.test/api/otel", {
      method: "POST",
      headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
      body: rawBody,
    });
    const response = await POST(request as never);
    assert.equal(response.status, 422, rawBody);
    assert.match((await response.json()).error, /resourceSpans/);
  }
});

test("gen_ai.response.model names the model when no request model is sent, and the request model is the fallback", async () => {
  const input = { key: "ai.input", value: { stringValue: "hi" } };
  const system = { key: "gen_ai.system", value: { stringValue: "openai" } };
  const request = { key: "gen_ai.request.model", value: { stringValue: "gpt-4o" } };
  const response = { key: "gen_ai.response.model", value: { stringValue: "gpt-4o-2024-08-06" } };
  await exportSpans([
    span({ spanId: "a", parentSpanId: "root", kind: 3, attributes: [system, response, input] }),
    span({ spanId: "b", parentSpanId: "root", kind: 3, attributes: [response, request, input] }),
    span({ spanId: "root" }),
  ]);

  assert.deepEqual(g.__sent.slice(0, 2).map((event) => event.data.modelId), ["gpt-4o-2024-08-06", "gpt-4o-2024-08-06"]);
});

test("GenAI message events fill the input and output when no prompt attributes exist", async () => {
  const str = (key: string, stringValue: string) => ({ key, value: { stringValue } });
  const events = [
    { name: "gen_ai.system.message", attributes: [str("content", "Be brief.")] },
    { name: "gen_ai.user.message", attributes: [str("content", "Hello")] },
    { name: "gen_ai.choice", attributes: [str("message", JSON.stringify({ role: "assistant", content: "Hi there" }))] },
  ];
  await exportSpans([
    span({ spanId: "ev", parentSpanId: "root", kind: 3, events }),
    span({ spanId: "single", parentSpanId: "root", kind: 3, events: [events[1], events[2]] }),
    span({ spanId: "attr", parentSpanId: "root", kind: 3, attributes: [str("ai.input", "from attribute")], events }),
    span({ spanId: "root" }),
  ]);

  const byId = (id: string) => g.__sent.find((event) => event.data.spanId === id)!.data;
  assert.deepEqual(JSON.parse(byId("ev").input as string), [
    { role: "system", content: "Be brief." },
    { role: "user", content: "Hello" },
  ]);
  assert.equal(byId("ev").output, "Hi there");
  assert.equal(byId("single").input, "Hello");
  assert.equal(byId("attr").input, "from attribute");
  assert.equal(byId("attr").output, "Hi there");
});

// A minimal protobuf encoder, written from the OTLP .proto field numbers, builds real wire bytes.
const pbVarint = (n: bigint | number) => {
  let v = BigInt.asUintN(64, BigInt(n));
  const out: number[] = [];
  while (v > BigInt(0x7f)) { out.push(Number(v & BigInt(0x7f)) | 0x80); v >>= BigInt(7); }
  out.push(Number(v));
  return out;
};
const pbLen = (field: number, bytes: number[] | Uint8Array) => [...pbVarint((field << 3) | 2), ...pbVarint(bytes.length), ...bytes];
const pbStr = (field: number, value: string) => pbLen(field, new TextEncoder().encode(value));
const pbInt = (field: number, value: bigint | number) => [...pbVarint(field << 3), ...pbVarint(value)];
const pbFixed64 = (field: number, value: bigint) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return [...pbVarint((field << 3) | 1), ...bytes];
};
const pbDouble = (field: number, value: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value, true);
  return [...pbVarint((field << 3) | 1), ...bytes];
};
const pbAttr = (key: string, anyValue: number[]) => pbLen(9, [...pbStr(1, key), ...pbLen(2, anyValue)]);
const hexBytes = (h: string) => h.match(/../g)!.map((b) => parseInt(b, 16));

function protobufRequest(body: number[], headers: Record<string, string> = {}) {
  return new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/x-protobuf", ...headers },
    body: new Uint8Array(body),
  });
}

test("a protobuf export is decoded to the same spans the JSON path produces and answered in protobuf", async () => {
  const traceId = "0102030405060708090a0b0c0d0e0f10";
  const child = [
    ...pbLen(1, hexBytes(traceId)), ...pbLen(2, hexBytes("1111111111111111")), ...pbLen(4, hexBytes("2222222222222222")),
    ...pbStr(5, "chat"), ...pbInt(6, 3),
    ...pbFixed64(7, BigInt(1700000000000000000)), ...pbFixed64(8, BigInt(1700000001000000000)),
    ...pbAttr("gen_ai.request.model", pbStr(1, "gpt-4o")),
    ...pbAttr("gen_ai.usage.input_tokens", pbInt(3, 1000)),
    ...pbAttr("ai.input", pbStr(1, "hi")),
    ...pbAttr("uncoil.stream.chunk", pbInt(2, 1)),
    ...pbAttr("score", pbDouble(4, 0.5)),
    ...pbAttr("tags", pbLen(5, pbLen(1, pbStr(1, "a")))),
    ...pbLen(11, [...pbFixed64(1, BigInt(1700000000500000000)), ...pbStr(2, "gen_ai.choice")]),
  ];
  const root = [
    ...pbLen(1, hexBytes(traceId)), ...pbLen(2, hexBytes("2222222222222222")), ...pbLen(4, []),
    ...pbStr(5, "agent"), ...pbInt(6, 1),
    ...pbFixed64(7, BigInt(1700000000000000000)), ...pbFixed64(8, BigInt(1700000001000000000)),
    ...pbLen(15, [...pbStr(2, "boom"), ...pbInt(3, 2)]),
    ...pbInt(99, 7), // unknown field is skipped
  ];
  const resource = pbLen(1, [...pbLen(1, [...pbStr(1, "service.name"), ...pbLen(2, pbStr(1, "my-agent"))])]);
  const body = pbLen(1, [...resource, ...pbLen(2, [...pbLen(1, pbStr(1, "scope")), ...pbLen(2, child), ...pbLen(2, root)])]);

  const response = await POST(protobufRequest(body) as never);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/x-protobuf");
  assert.equal((await response.arrayBuffer()).byteLength, 0);
  const [sentChild, sentRoot] = g.__sent.map((event) => event.data);
  assert.equal(sentChild.spanId, "1111111111111111");
  assert.equal(sentChild.runId, `otel_${traceId}`);
  assert.equal(sentChild.parentSpanId, "2222222222222222");
  assert.equal(sentChild.spanType, "llm_call");
  assert.equal(sentChild.modelId, "gpt-4o");
  assert.equal(sentChild.inputTokens, 1000);
  assert.equal(sentChild.costUsd, 0.0025);
  assert.equal(sentChild.latencyMs, 1000);
  assert.equal(sentChild.isStreamChunk, true);
  assert.equal((sentChild.metadata as Record<string, unknown>).score, "0.5");
  assert.equal((sentChild.metadata as Record<string, unknown>).tags, '[{"stringValue":"a"}]');
  assert.equal(sentRoot.spanType, "error");
  assert.equal(sentRoot.parentSpanId, "");
  assert.equal(sentRoot.errorMessage, "boom");
});

test("a truncated protobuf body gets a 422 and queues nothing", async () => {
  const body = pbLen(1, pbLen(2, pbLen(2, [...pbStr(5, "agent")]))).slice(0, -3);
  const response = await POST(protobufRequest(body) as never);

  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /protobuf/);
  assert.equal(g.__sent.length, 0);
});

test("boolean and numeric attribute values are read, and arrays are kept as JSON", async () => {
  await exportSpans([
    span({
      spanId: "chunk",
      parentSpanId: "root",
      kind: 3,
      attributes: [
        { key: "ai.input", value: { stringValue: "hi" } },
        { key: "uncoil.stream.chunk", value: { boolValue: true } },
        { key: "uncoil.stream.final", value: { boolValue: false } },
        { key: "gen_ai.usage.input_tokens", value: { intValue: 12 } },
        { key: "gen_ai.response.finish_reasons", value: { arrayValue: { values: [{ stringValue: "stop" }] } } },
      ],
    }),
  ]);

  const data = g.__sent[0].data;
  assert.equal(data.isStreamChunk, true);
  assert.equal(data.streamFinal, false);
  assert.equal(data.inputTokens, 12);
  assert.deepEqual((data.metadata as Record<string, unknown>)["gen_ai.response.finish_reasons"], '[{"stringValue":"stop"}]');
});

test("resources without scopeSpans and spans without an end time are accepted", async () => {
  const request = new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
    body: JSON.stringify({
      resourceSpans: [{ resource: {} }, { scopeSpans: [{ spans: [span({ endTimeUnixNano: undefined })] }, {}] }],
    }),
  });
  const response = await POST(request as never);

  assert.equal(response.status, 202);
  assert.equal(g.__sent[0].data.latencyMs, 0);
  assert.equal(g.__sent[0].data.createdAt, "2023-11-14T22:13:20.000Z");
});

test("a span whose end time is before its start time reports zero latency, not a negative one", async () => {
  const response = await exportSpans([span({ startTimeUnixNano: "1700000002000000000", endTimeUnixNano: "1700000001000000000" })]);

  assert.equal(response.status, 202);
  assert.equal(g.__sent[0].data.latencyMs, 0);
});

test("a span without a model falls back to the service name of its own resource", async () => {
  const resource = (name: string) => ({ attributes: [{ key: "service.name", value: { stringValue: name } }] });
  const child = (spanId: string) =>
    span({ spanId, parentSpanId: "root", kind: 3, attributes: [{ key: "ai.input", value: { stringValue: "hi" } }] });
  const request = new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
    body: JSON.stringify({
      resourceSpans: [
        { resource: resource("planner"), scopeSpans: [{ spans: [child("a")] }] },
        { resource: resource("retriever"), scopeSpans: [{ spans: [child("b")] }] },
      ],
    }),
  });
  await POST(request as never);

  assert.deepEqual(g.__sent.map((event) => event.data.modelId), ["planner", "retriever"]);
});

test("selected resource attributes are stored in span metadata, and the span's own value wins", async () => {
  const request = new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
    body: JSON.stringify({
      resourceSpans: [{
        resource: { attributes: [
          { key: "telemetry.sdk.name", value: { stringValue: "opentelemetry" } },
          { key: "telemetry.sdk.language", value: { stringValue: "python" } },
          { key: "host.name", value: { stringValue: "h".repeat(400) } },
          { key: "service.namespace", value: { stringValue: "billing" } },
          { key: "gen_ai.system", value: { stringValue: "openai" } },
          { key: "process.command_line", value: { stringValue: "run --token abc" } },
        ] },
        scopeSpans: [{ spans: [
          span({ spanId: "a", attributes: [{ key: "ai.input", value: { stringValue: "hi" } }] }),
          span({ spanId: "b", attributes: [{ key: "ai.input", value: { stringValue: "hi" } }, { key: "gen_ai.system", value: { stringValue: "anthropic" } }] }),
        ] }],
      }],
    }),
  });
  await POST(request as never);

  const [a, b] = g.__sent.map((event) => event.data.metadata as Record<string, unknown>);
  assert.equal(a["telemetry.sdk.name"], "opentelemetry");
  assert.equal(a["telemetry.sdk.language"], "python");
  assert.equal(a["service.namespace"], "billing");
  assert.equal(a["gen_ai.system"], "openai");
  assert.equal((a["host.name"] as string).length, 256);
  assert.equal("process.command_line" in a, false);
  assert.equal(b["gen_ai.system"], "anthropic");
});

function gzipRequest(payload: Buffer | string, headers: Record<string, string> = {}) {
  return new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json", "content-encoding": "gzip", ...headers },
    body: gzipSync(payload),
  });
}

test("a gzip-encoded OTLP JSON body is decompressed and ingested", async () => {
  const body = JSON.stringify({ resourceSpans: [{ scopeSpans: [{ spans: [span({ spanId: "gz" })] }] }] });
  const response = await POST(gzipRequest(body) as never);

  assert.equal(response.status, 202);
  assert.deepEqual(g.__sent.map((event) => event.data.spanId), ["gz"]);
});

test("a gzip body that expands past the size cap is rejected with 413", async () => {
  const bomb = JSON.stringify({ resourceSpans: [], pad: "a".repeat(5 * 1024 * 1024) });
  const compressed = gzipSync(bomb);
  assert.ok(compressed.byteLength < 1024 * 1024);
  const response = await POST(gzipRequest(bomb) as never);

  assert.equal(response.status, 413);
  assert.equal(g.__sent.length, 0);
});

test("an unsupported content encoding is answered with 415", async () => {
  const response = await POST(gzipRequest("{}", { "content-encoding": "br" }) as never);

  assert.equal(response.status, 415);
});

test("a body that is not valid gzip is answered with 422", async () => {
  const request = new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json", "content-encoding": "gzip" },
    body: "not gzip",
  });
  assert.equal((await POST(request as never)).status, 422);
});

test("masks synthetic contact and platform credentials in OTEL metadata", async () => {
  const response = await exportSpans([span({ attributes: [
    { key: "diagnostic", value: { stringValue: "fixture" + "@example.com" } },
    { key: "detail", value: { stringValue: "uncoil_sk_" + "eu_abcdefghijk" } },
  ] })]);
  assert.equal(response.status, 202);
  const metadata = JSON.stringify(g.__sent[0].data.metadata);
  assert.ok(!metadata.includes("fixture" + "@example.com"));
  assert.ok(!metadata.includes("uncoil_sk_" + "eu_abcdefghijk"));
});

/** One export of LiveKit steps. `sent` lists what was stored, with the step around each one. */
async function exportCall(livekit: Record<string, unknown>[], own: Record<string, unknown>[] = []): Promise<Record<string, Record<string, unknown>>> {
  const resource = { attributes: [{ key: "service.name", value: { stringValue: "sales-caller" } }] };
  const body = { resourceSpans: [{ resource, scopeSpans: [{ scope: { name: "livekit-agents" }, spans: livekit }, { scope: { name: "sales" }, spans: own }] }] };
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST", headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" }, body: JSON.stringify(body),
  }) as never);
  assert.equal(response.status, 202);
  return Object.fromEntries(g.__sent.map(({ data }) => [data.spanId, data]));
}
const step = (spanId: string, parentSpanId: string | undefined, name: string, attributes: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => span({
  spanId, parentSpanId, name, ...extra,
  attributes: Object.entries(attributes).map(([key, value]) => ({ key, value: typeof value === "number" ? { intValue: value } : typeof value === "boolean" ? { boolValue: value } : Array.isArray(value) ? { arrayValue: { values: value.map((item) => ({ stringValue: item })) } } : typeof value === "object" ? value : { stringValue: value } })),
});
const said = (role: string, content: string) => JSON.stringify([{ role, parts: [{ type: "text", content }] }]);
const request = (reply?: string) => ({
  "gen_ai.operation.name": "chat", "gen_ai.request.model": "gpt-4o-mini", "gen_ai.input.messages": said("user", "Hello?"),
  "gen_ai.usage.input_tokens": reply ? 1000 : 0, "gen_ai.usage.output_tokens": reply ? 20 : 0,
  ...(reply ? { "gen_ai.output.messages": said("assistant", reply) } : { "gen_ai.response.finish_reasons": ["error"] }),
});

test("a LiveKit call keeps one step per model and voice request, and what was inside a repeat moves up", async () => {
  const sent = await exportCall([
    step("session", undefined, "agent_session"),
    step("activity", "session", "start_agent_activity", { "gen_ai.operation.name": "create_agent", "gen_ai.request.model": "gpt-4o-mini" }),
    step("noise", "session", "user_turn", { "gen_ai.request.model": "nova-3", "lk.stt.events": "[]" }),
    step("turn", "session", "agent_turn", { "gen_ai.operation.name": "invoke_agent" }),
    step("node", "turn", "llm_node", { "gen_ai.request.model": "gpt-4o-mini" }),
    step("llm", "node", "llm_request", request("Hi, this is Anna.")),
    step("attempt", "llm", "llm_request_run", { "gen_ai.request.model": "gpt-4o-mini" }),
    step("voice-node", "turn", "tts_node", { "gen_ai.request.model": "sonic" }),
    step("voice", "voice-node", "tts_request", { "gen_ai.request.model": "sonic" }),
    step("voice-attempt", "voice", "tts_request_run", { "gen_ai.request.model": "sonic" }),
  ], [step("lookup", "attempt", "crm_lookup", { "input.value": "Anna" })]);

  assert.deepEqual(Object.values(sent).map((data) => [data.spanId, data.parentSpanId]), [["session", ""], ["turn", "session"], ["llm", "turn"], ["voice", "turn"], ["lookup", "llm"]]);
  assert.deepEqual([sent.lookup.modelId, sent.lookup.traceName, sent.llm.modelId], ["", "crm_lookup", "gpt-4o-mini"]);
});

test("LiveKit steps that are not repeats stay: a failed try, and a model node an agent replaced with its own code", async () => {
  const sent = await exportCall([
    step("llm", "turn", "llm_request", request("Hi")),
    step("failed-try", "llm", "llm_request_run", {}, { status: { code: 2, message: "overloaded" } }),
    step("own-node", "turn", "llm_node", { "gen_ai.request.model": "local" }),
    step("hidden-words", "session", "user_turn", { "gen_ai.request.model": "nova-3", "lk.stt.events": '[{"type": "final_transcript", "transcript_length": 12}]' }),
    step("failed-check", "session", "voicemail_check", {}, { status: { code: 2, message: "timed out" } }),
    step("failed-tool", "session", "function_tool", { "gen_ai.tool.name": "look_up_price" }, { status: { code: 2, message: "down" } }),
  ]);
  assert.deepEqual(Object.keys(sent), ["llm", "failed-try", "own-node", "hidden-words", "failed-check", "failed-tool"]);
  assert.deepEqual([sent["failed-check"].modelId, sent["failed-tool"].modelId], ["voicemail_check", ""]);
});

test("a model request LiveKit dropped does not make a healthy call read as one that gave up", async () => {
  const sent = await exportCall([
    step("session", undefined, "agent_session"),
    step("answered", "session", "llm_request", request("It is 39 euro.")),
    step("dropped", "session", "llm_request", request(), { startTimeUnixNano: "1700000000500000000" }),
  ]);
  assert.match(String(sent.dropped.output), /^No reply: /);
  assert.equal(classifyRun(Object.values(sent) as never, { status: "completed" }), null);
});

test("a voice call whose model really answered with nothing still reads as one that gave up", async () => {
  const sent = await exportCall([
    step("session", undefined, "agent_session"),
    step("tool", "session", "function_tool", { "gen_ai.tool.name": "look_up_price", "output.value": "39 euro" }),
    step("node", "session", "llm_node", { "lk.pii.response.text": "" }),
    step("empty", "node", "llm_request", { ...request(), "gen_ai.response.finish_reasons": [] }),
  ]);
  assert.equal(classifyRun(Object.values(sent) as never, { status: "completed" })?.type, "gave_up");
});

test("a caller who hangs up before the model's first word does not make the call read as one that gave up", async () => {
  const sent = await exportCall([
    step("session", undefined, "agent_session"),
    step("tool", "session", "function_tool", { "gen_ai.tool.name": "look_up_price", "output.value": "39 euro" }),
    step("node", "session", "llm_node"),
    step("cut-off", "node", "llm_request", { ...request(), "gen_ai.response.finish_reasons": [] }),
    step("fallback-node", "session", "llm_node"),
    step("fallback", "fallback-node", "llm_fallback_adapter"),
    step("cut-off-too", "fallback", "llm_request", { ...request(), "gen_ai.response.finish_reasons": [] }),
  ]);
  assert.match(`${sent["cut-off"].output} ${sent["cut-off-too"].output}`, /^No reply: .* No reply: /);
  assert.equal(classifyRun(Object.values(sent) as never, { status: "completed" }), null);
});

test("a request dropped as the caller hangs up does not hide a last answer that was a refusal", async () => {
  const sent = await exportCall([
    step("refused", "session", "llm_request", request("I'm sorry, I can't help with that.")),
    step("dropped", "session", "llm_request", request(), { startTimeUnixNano: "1700000000500000000" }),
  ]);
  const label = classifyRun(Object.values(sent) as never, { status: "completed" });
  assert.deepEqual([label?.type, label?.stepId], ["gave_up", "refused"]);
});

test("a call inside a job that only LiveKit Cloud is told about still ends its run", async () => {
  const call = step("session", "job", "agent_session");
  assert.equal((await exportCall([call])).session.spanType, "run_end");
  g.__sent.length = 0;
  const whole = await exportCall([call, step("job", undefined, "job_entrypoint")]);
  assert.deepEqual([whole.job.spanType, whole.session?.spanType], ["run_end", undefined]);
});

test("the shutdown LiveKit reports after a call is no run of its own, unless something happened in it", async () => {
  const shutdown = (traceId: string) => [
    step(`${traceId}-root`, undefined, "job_shutdown", {}, { traceId }),
    step(`${traceId}-callback`, `${traceId}-root`, "shutdown_callback", {}, { traceId }),
  ];
  const summary = step("summary", "busy-callback", "summarize_call", { "input.value": "transcript" }, { traceId: "busy" });
  const failed = step("save", "broken-root", "shutdown_callback", {}, { traceId: "broken", status: { code: 2, message: "CRM down" } });
  const sent = await exportCall([...shutdown("idle"), ...shutdown("busy"), ...shutdown("broken"), failed], [summary]);
  assert.deepEqual(Object.keys(sent).sort(), ["broken-root", "busy-root", "save", "summary"]);
});

test("a LiveKit call shows what was said, what the tool returned and which reply was muted", async () => {
  const sent = await exportCall([
    step("session", undefined, "agent_session", { "lk.agent_name": "sales" }),
    step("caller", "session", "user_turn", { "gen_ai.request.model": "nova-3", "lk.pii.user_transcript": "What does the front light cost?", "lk.transcript_confidence": 1 }),
    step("turn", "session", "agent_turn", { "gen_ai.operation.name": "invoke_agent", "lk.pii.user_input": "What does the front light cost?", "lk.pii.response.text": "It is 39 euro." }),
    step("tool", "turn", "function_tool", { "gen_ai.tool.name": "look_up_price", "lk.pii.function_tool.arguments": '{"sku":"front"}', "lk.pii.function_tool.output": "39 euro", "lk.function_tool.is_error": false }),
    step("voice", "turn", "tts_request", { "gen_ai.request.model": "sonic", "lk.pii.input_text": "It is 39 euro." }),
    step("muted", "session", "on_user_turn_completed", {}, { events: [{ name: "stop_response", timeUnixNano: "1700000000500000000" }] }),
    step("not-muted", "session", "on_user_turn_completed"),
  ]);
  const words = (id: string) => [sent[id].input, sent[id].output];

  assert.equal(sent.session.traceName, "sales");
  assert.deepEqual(words("caller"), ["What does the front light cost?", ""]);
  assert.deepEqual(words("turn"), ["What does the front light cost?", "It is 39 euro."]);
  assert.deepEqual(words("tool"), ['{"sku":"front"}', "39 euro"]);
  assert.deepEqual(words("voice"), ["It is 39 euro.", ""]);
  assert.deepEqual([words("muted")[1], "not-muted" in sent], ["No reply: on_user_turn_completed raised StopResponse.", false]);
  assert.deepEqual([sent.caller.modelId, sent.voice.modelId, sent.tool.errorType], ["", "", ""]);
  assert.match(JSON.stringify(sent.caller.metadata), /nova-3/);
  assert.doesNotMatch(JSON.stringify(sent.turn.metadata), /front light|39 euro/);
});

test("a LiveKit tool that raised is a failed step, though the call went on", async () => {
  const sent = await exportCall([
    step("tool", "turn", "function_tool", { "gen_ai.tool.name": "look_up_price", "lk.pii.function_tool.output": "price db down", "lk.function_tool.is_error": true }),
  ]);
  assert.deepEqual([sent.tool.spanType, sent.tool.errorType, sent.tool.toolName, sent.tool.output], ["error", "tool_error", "look_up_price", "price db down"]);
});

test("words from LiveKit versions before the pii names are read too", async () => {
  const sent = await exportCall([step("caller", "session", "user_turn", { "lk.user_transcript": "Hello?" })]);
  assert.deepEqual([sent.caller.input, sent.caller.modelId], ["Hello?", ""]);
});

test("a LiveKit shutdown ends its run when an earlier export already stored work from it", async () => {
  g.__stored = ["otel_split"];
  try {
    const sent = await exportCall([step("root", undefined, "job_shutdown", {}, { traceId: "split" })]);
    assert.equal(sent.root.spanType, "run_end");
  } finally { g.__stored = undefined; }
});

test("odd LiveKit steps are stored or skipped, never refused", async () => {
  const sent = await exportCall([
    step("shared", "turn", "llm_request_run"),
    step("shared", "turn", "function_tool", { "gen_ai.tool.name": "look_up_price", "input.value": "front" }),
    step("numbered", "turn", 5 as never), step("nameless", "turn", undefined as never, { "input.value": "Hello?" }),
    { ...step("odd-lists", "turn", "llm_request"), attributes: [{ key: "gen_ai.response.finish_reasons", value: { arrayValue: { values: {} } } }, { key: "gen_ai.request.model" }, { key: "input.value", value: { stringValue: "Hello?" } }, { key: 5, value: { doubleValue: 1 } }, {}] },
    step("loop-a", "loop-b", "llm_request_run"), step("loop-b", "loop-a", "llm_request_run"),
    step("in-loop", "loop-a", "function_tool", { "gen_ai.tool.name": "look_up_price" }),
  ]);
  assert.deepEqual([sent.shared.toolName, Object.keys(sent)], ["look_up_price", ["shared", "nameless", "odd-lists", "in-loop"]]);
});

test("a LiveKit model node adds no second model call when its request was in an earlier export", async () => {
  const node = { "lk.pii.chat_ctx": said("system", "Sell bike lights."), "lk.pii.response.text": "It is 39 euro." };
  const sent = await exportCall([
    step("late", "turn", "llm_node", { ...node, "gen_ai.request.model": "gpt-4o-mini" }),
    step("late-voice", "turn", "tts_node", { "gen_ai.request.model": "sonic" }),
    step("own-code", "turn", "llm_node", { ...node, "gen_ai.operation.name": "chat" }),
  ]);
  assert.deepEqual([sent.late, sent["late-voice"], sent["own-code"]].map((data) => [data.spanType, data.modelId]), [["internal", ""], ["internal", ""], ["llm_call", "sales-caller"]]);
  assert.deepEqual([sent.late.input, sent.late.output, sent["own-code"].output], ["", "It is 39 euro.", "It is 39 euro."]);
});

test("LiveKit text that is not shown as input or output stays in metadata, and small numbers stay exact", async () => {
  const sent = await exportCall([
    step("turn", "session", "agent_turn", { "gen_ai.operation.name": "invoke_agent", "lk.pii.user_input": "Hi", "lk.pii.instructions": "Offer 10% off" }),
    step("llm", "turn", "llm_request", { ...request("Hi"), "gen_ai.usage.cost": { doubleValue: 0.00042 }, "my.score": { doubleValue: 0.00012 }, "lk.delay": { doubleValue: 0.5000123456789012 }, "lk.odds": { doubleValue: 0.00042 } }),
  ]);
  const metadata = sent.llm.metadata as Record<string, unknown>;
  assert.match(JSON.stringify(sent.turn.metadata), /Offer 10% off/);
  assert.deepEqual([sent.llm.costUsd, Number(metadata["my.score"]), Number(metadata["lk.delay"]), Number(metadata["lk.odds"])], [0.00042, 0.00012, 0.5, 0.00042]);
});

test("joining the room is no run of its own, and Node's repeated voice requests are skipped", async () => {
  const sent = await exportCall([
    step("join", undefined, "room_connect", {}, { traceId: "join" }),
    step("failed-join", undefined, "room_connect", {}, { traceId: "failed-join", status: { code: 2, message: "timed out" } }),
    step("voice", "turn", "tts_request"),
    step("voice-try", "voice", "tts_request_run"),
    step("sentence", "voice-try", "tts_request"),
  ]);
  assert.deepEqual(Object.keys(sent), ["failed-join", "voice"]);
});

const at = (second: number) => ({ startTimeUnixNano: String(BigInt(1_790_000_000 + second) * BigInt(1_000_000_000)), endTimeUnixNano: String(BigInt(1_790_000_001 + second) * BigInt(1_000_000_000)) });
const down = { status: { code: 2, message: "Error code: 500" } };

/** Sends the exports of one LiveKit call and returns how its last step was stored. */
async function endOf(...exports: Record<string, unknown>[][]) {
  for (const steps of exports) await exportCall(steps);
  const { session } = await exportCall([step("session", undefined, "agent_session")]);
  return [session.spanType, session.output];
}
const unanswered = ["error", "The call ended on a failed model request."];
const speaks = (second: number) => step(`words-${second}`, "session", "user_turn", { "lk.pii.user_transcript": "Hello?" }, at(second));
const tries = (second: number, extra: Record<string, unknown> = {}) => step(`try-${second}`, "request", "llm_request_run", {}, { ...at(second), ...extra });

test("a voice call whose last question only met failed model requests is failed, in whatever order its steps arrive", async () => {
  assert.deepEqual(await endOf([speaks(1), tries(2)], [speaks(3), tries(4, down), tries(5, down)]), unanswered);
  g.__strings.clear(); g.__claims.clear();
  assert.deepEqual(await endOf([tries(5, down)], [tries(2), speaks(3)], [tries(4, down)]), unanswered);
  g.__strings.clear(); g.__claims.clear();
  assert.deepEqual(await endOf([tries(1, down)]), unanswered);
});

test("a voice call that got an answer is not failed by a model that broke beside it", async () => {
  const retried = [speaks(1), tries(2, down), tries(3)];
  const testedAgainWhileTheBackupAnswered = [speaks(4), tries(5, down), tries(6), tries(7, down)];
  assert.deepEqual(await endOf(retried, testedAgainWhileTheBackupAnswered, [speaks(8)]), ["run_end", ""]);
  const atOnce = [speaks(9), tries(10), { ...tries(10, down), spanId: "side-model" }];
  assert.deepEqual(await endOf(atOnce), ["run_end", ""]);
  const cough = step("cough", "session", "user_turn", { "lk.stt.events": "[]" }, at(12));
  assert.deepEqual(await endOf([cough, { ...tries(13, down), spanId: "summary" }]), ["run_end", ""]);
});

test("an answer from a speech-to-speech model or the agent's own code counts, and a side model that failed doesn't", async () => {
  for (const [name, attributes] of Object.entries({ realtime_inference: {}, llm_node: { "gen_ai.operation.name": "chat" } })) {
    assert.deepEqual(await endOf([speaks(1), step(name, "turn", name, attributes, at(2)), tries(3, down)]), ["run_end", ""]);
    g.__strings.clear(); g.__claims.clear();
  }
  const afterItsOwnModelFailed = step("node", "turn", "llm_node", { "lk.pii.response.text": "Hello" }, at(2));
  assert.deepEqual(await endOf([speaks(1), afterItsOwnModelFailed, tries(3, down)]), ["run_end", ""]);
  g.__strings.clear(); g.__claims.clear();
  assert.deepEqual(await endOf([speaks(1), step("node", "turn", "llm_node", { "lk.pii.response.text": "" }, at(2)), tries(3, down)]), unanswered);
  const pipecat = await exportPipecat([step("spoken", "turn", "llm_response", {}, at(1)), ask("side", 2, asked, "", down), step("call", undefined, "conversation")]);
  assert.equal(pipecat.call.spanType, "run_end");
});

test("a LiveKit Cloud call that ends in a later export than its failed request is failed", async () => {
  await exportCall([speaks(1), tries(2, down)]);
  const { session } = await exportCall([step("session", "job-only-livekit-gets", "agent_session")]);
  assert.deepEqual([session.spanType, session.output], unanswered);
});

test("an export with too many steps is refused before anything of it is remembered", async () => {
  const resourceSpans = [{ scopeSpans: [{ scope: { name: "pipecat" }, spans: Array.from({ length: 5000 }, (_, index) => step(`s-${index}`, undefined, "llm", {}, { traceId: `t-${index}` })) }] }];
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST", headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" }, body: JSON.stringify({ resourceSpans }),
  }) as never);
  assert.deepEqual([response.status, g.__strings.size], [413, 0]);
});

/** One export of Pipecat steps. Returns everything stored so far, by step id, with a tool step under its tool's name. */
async function exportPipecat(spans: Record<string, unknown>[], service = "sales-bot"): Promise<Record<string, Record<string, unknown>>> {
  const resource = { attributes: [{ key: "service.name", value: { stringValue: service } }] };
  const isTurn = ({ name }: Record<string, unknown>) => name === "turn" || name === "conversation";
  const scopeSpans = [{ scope: { name: "pipecat" }, spans: spans.filter((item) => !isTurn(item)) }, { scope: { name: "pipecat.turn" }, spans: spans.filter(isTurn) }];
  const response = await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST", headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" }, body: JSON.stringify({ resourceSpans: [{ resource, scopeSpans }] }),
  }) as never);
  assert.equal(response.status, 202);
  return Object.fromEntries(g.__sent.map(({ data }) => [data.toolName || data.spanId, data]));
}
const asked = [{ role: "system", content: "Sell bike lights." }, { role: "user", content: "What does it cost?" }];
const toldTool = (content: string) => [...asked, { role: "assistant", tool_calls: [{ id: "call_1", type: "function", function: { name: "look_up_price", arguments: '{"sku":"front"}' } }] }, { role: "tool", tool_call_id: "call_1", content }];
const ask = (spanId: string, second: number, messages: unknown, output = "", extra: Record<string, unknown> = {}) => step(spanId, "turn", "llm", {
  "gen_ai.operation.name": "chat", "gen_ai.request.model": "gpt-4o-mini", "metrics.ttfb": { doubleValue: 0.25 }, input: JSON.stringify(messages), output,
}, { ...at(second), ...extra });

test("a Pipecat call reads as one conversation: who said what, the tool with its result, and the call's name", async () => {
  const sent = await exportPipecat([
    step("caller", "turn", "stt", { "gen_ai.request.model": "nova-3", transcript: "What does it cost?" }),
    ask("first", 1, asked),
    ask("second", 3, toldTool('{"price": "39 euro"}'), "It is 39 euro."),
    step("voice", "turn", "tts", { "gen_ai.request.model": "sonic", text: "It is 39 euro." }),
    step("turn", "call", "turn", { "turn.number": 2, "turn.was_interrupted": true, "turn.user_bot_latency_seconds": { doubleValue: 1.04 } }),
    step("call", undefined, "conversation", { "conversation.id": "caller-7", "conversation.type": "voice" }),
  ]);
  const words = (id: string) => [sent[id].input, sent[id].output, sent[id].modelId];

  assert.deepEqual([sent.call.traceName, sent.call.spanType, sent.call.sessionId, sent.call.modelId], ["sales-bot", "run_end", "caller-7", ""]);
  assert.deepEqual([sent.turn.traceName, sent.turn.parentSpanId, ...words("turn")], ["turn 2", "call", "", "The agent answered after 1.0 s. The turn was cut short by the caller or by the end of the call.", ""]);
  assert.deepEqual([words("caller"), words("voice")], [["What does it cost?", "", ""], ["It is 39 euro.", "", ""]]);
  assert.deepEqual([JSON.parse(sent.second.input as string).at(-2).content, words("second")[1]], ['look_up_price({"sku":"front"})', "It is 39 euro."]);
  assert.deepEqual([sent.look_up_price.spanType, sent.look_up_price.parentSpanId, ...words("look_up_price")], ["tool_call", "turn", '{"sku":"front"}', '{"price": "39 euro"}', ""]);
  assert.doesNotMatch(JSON.stringify([sent.second.metadata, sent.voice.metadata]), /39 euro/);
});

test("a session and a name the developer set on a Pipecat call are kept", async () => {
  const sent = await exportPipecat([
    step("turn", "call", "turn", { "conversation.id": "random" }),
    step("call", undefined, "conversation", { "conversation.id": "random", "session.id": "caller-7", "ai.trace.name": "Bookings" }),
  ]);
  assert.deepEqual([sent.turn.sessionId, sent.call.sessionId, sent.call.traceName], ["", "caller-7", "Bookings"]);
});

test("a Pipecat tool that runs beside the conversation gets its result once it has one", async () => {
  const note = (status: string, result?: string) => JSON.stringify({ type: "async_tool", status, tool_call_id: "call_1", description: "Wait.", result });
  const started = toldTool(note("running"));
  let sent = await exportPipecat([ask("first", 1, asked), ask("second", 2, started), ask("third", 3, [...started, { role: "developer", content: note("running", "partial") }])]);
  assert.equal("look_up_price" in sent, false);
  sent = await exportPipecat([ask("fourth", 4, [...started, { role: "developer", content: note("finished", "39 euro") }])]);
  assert.deepEqual([sent.look_up_price.spanType, sent.look_up_price.output], ["tool_call", "39 euro"]);
  assert.deepEqual(JSON.parse(sent.fourth.input as string).at(-1), { role: "tool", content: "39 euro" });
});

test("a Pipecat tool is one step though every later request repeats it, and a tool that raised is failed", async () => {
  const raised = JSON.stringify("The function `look_up_price` failed and returned no result.");
  const tools = () => g.__sent.filter(({ data }) => data.toolName === "look_up_price").map(({ data }) => data);
  await exportPipecat([ask("first", 1, asked), ask("waiting", 2, toldTool("IN_PROGRESS"))]);
  assert.equal(tools().length, 0);
  await exportPipecat([ask("fourth", 4, toldTool(raised)), ask("third", 3, toldTool(raised))]);
  await exportPipecat([ask("fifth", 5, toldTool(raised))]);
  assert.deepEqual(tools().map((data) => [data.spanType, data.errorType, data.output]), [["error", "tool_error", raised]]);

  const [first] = tools();
  g.__claims.clear();
  await exportPipecat([ask("third", 3, toldTool(raised))]);
  assert.deepEqual(tools().map((data) => data.spanId), [first.spanId, first.spanId]);
});

test("a Pipecat call left without an answer by a service that hides its errors is failed, and one that was cut off is not", async () => {
  const empty = (second: number, provider = "gcp.gemini") => step(`empty-${second}`, "turn", "llm", { "gen_ai.provider.name": provider, "gen_ai.usage.input_tokens": 0 }, at(second));
  const answered = (second: number) => step(`answer-${second}`, "turn", "llm", { "gen_ai.provider.name": "anthropic", "gen_ai.usage.input_tokens": 1000 }, at(second));
  const heard = (second: number) => step(`heard-${second}`, "turn", "stt", { transcript: "Hello?" }, at(second));
  const until = (second: number) => ({ ...at(0), endTimeUnixNano: at(second).startTimeUnixNano });
  const endedAt = (second: number, turnEnd = second) => [step("turn", "call", "turn", {}, until(turnEnd)), step("call", undefined, "conversation", {}, until(second))];
  const end = async (...exports: Record<string, unknown>[][]) => {
    g.__strings.clear(); g.__claims.clear();
    for (const steps of exports) await exportPipecat(steps);
    return g.__sent.at(-1)?.data.output;
  };
  const noAnswer = "The call ended on a model request that brought no answer.";

  assert.equal(await end([heard(1), answered(2), heard(4)], [empty(5)], endedAt(20)), noAnswer);
  assert.equal(await end([heard(1), empty(2, "anthropic"), heard(6), empty(7, "aws.bedrock"), ...endedAt(20)]), noAnswer);
  assert.equal(g.__sent.find(({ data }) => data.spanId === "empty-7")?.data.output, "No answer: the request ended without text or tokens.");
  const healthy = {
    "hung up while the model was asked": [heard(1), answered(2), heard(4), empty(5), ...endedAt(6)],
    "hung up, and the agent saved its notes for a while": [heard(1), answered(2), heard(4), empty(5), ...endedAt(20, 6)],
    "nobody spoke after the greeting": [step("voice", "turn", "tts", { text: "Hi, this is Anna." }, at(1)), empty(5), ...endedAt(20)],
    "said goodbye over the request, and hung up": [heard(1), answered(2), heard(4), empty(5), ...endedAt(8)],
    "talked on, and was answered": [heard(1), empty(2), heard(3), answered(4), ...endedAt(20)],
    "talked on, and hung up": [heard(1), answered(2), heard(4), empty(5), heard(6), ...endedAt(20)],
    "side model beside the answer": [heard(1), answered(2), empty(3), ...endedAt(20)],
    "agent said something itself": [heard(1), empty(2), step("voice", "turn", "tts", { text: "I will put you through." }, at(3)), ...endedAt(20)],
    "service that reports its errors": [heard(1), empty(2, "openai"), ...endedAt(20)],
  };
  for (const [name, steps] of Object.entries(healthy)) assert.equal(await end(steps), "", name);
});

test("a tool a Pipecat speech-to-speech model reported itself is not added again from a side request", async () => {
  await exportPipecat([step("own", "turn", "llm_tool_call", { "gen_ai.tool.name": "look_up_price" }), step("spoken", "turn", "llm_response", {}, at(1))]);
  await exportPipecat([ask("side", 2, toldTool("39 euro"))]);
  assert.equal(g.__sent.filter(({ data }) => data.toolName === "look_up_price").length, 1);
});

test("tools from before a Pipecat call are not steps of it, and without the cache a call is still stored", async () => {
  const sent = await exportPipecat([ask("first", 1, toldTool("39 euro"), "Hello again")]);
  assert.deepEqual(Object.keys(sent), ["first"]);
  g.__cacheDown = true;
  assert.ok((await exportPipecat([ask("other", 1, asked, "Hi", { traceId: "other" }), ask("next", 2, toldTool("39 euro"), "It is 39 euro.", { traceId: "other" })])).look_up_price);
});

test("tool calls are read from the message formats of Anthropic, Gemini and Bedrock", async () => {
  const formats: Record<string, (result: string) => unknown[]> = {
    anthropic: (content) => [{ role: "assistant", content: [{ type: "tool_use", id: "a", name: "book", input: { day: 1 } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content }] }],
    gemini: (value) => [{ role: "model", parts: [{ function_call: { id: "a", name: "book", args: { day: 1 } } }] }, { role: "user", parts: [{ function_response: { id: "a", name: "book", response: { value } } }] }],
    bedrock: (text) => [{ role: "assistant", content: [{ toolUse: { toolUseId: "a", name: "book", input: { day: 1 } } }] }, { role: "user", content: [{ toolResult: { toolUseId: "a", content: [{ text }] } }] }],
  };
  for (const [traceId, messages] of Object.entries(formats)) {
    const inTrace = { traceId };
    const sent = await exportPipecat([
      ask(`${traceId}-1`, 1, [{ role: "user", content: "Book it" }], "", inTrace), ask(`${traceId}-2`, 2, messages("IN_PROGRESS"), "One moment", inTrace), ask(`${traceId}-3`, 3, messages("done"), "Booked", inTrace),
    ]);
    assert.deepEqual([sent.book.runId, sent.book.input, sent.book.output], [`otel_${traceId}`, '{"day":1}', "done"]);
    assert.deepEqual(JSON.parse(sent[`${traceId}-3`].input as string), [{ role: traceId === "gemini" ? "model" : "assistant", content: 'book({"day":1})' }, { role: "tool", content: "done" }]);
  }
});

test("odd Pipecat steps are stored, never refused", async () => {
  const sent = await exportPipecat([
    step("plain", "turn", "llm", { input: "not json", output: "Hi" }), step("empty", "turn", "llm", { input: "[null, 5]", output: "Hi" }),
    step("nested", "turn", "llm", { input: '[{"role":5,"content":{"a":1},"tool_calls":[null,{"function":"x"}],"parts":[{}]}]', output: "Hi" }),
    step("no-roles", "turn", "llm", { input: '[{"type":"model_output","content":"Hi"}]', output: "Hi" }),
    step("deep", "turn", "llm", { input: `[{"role":"user","tool_calls":[{"id":"a","function":{"name":"x","arguments":${"[".repeat(6000)}${"]".repeat(6000)}}}]}]`, output: "Hi" }),
    { ...step("bare", "turn", "llm"), attributes: undefined }, { ...step("valueless", "turn", "tts"), attributes: [{ key: "text" }, {}] },
    step("call", undefined, "conversation", {}, { startTimeUnixNano: undefined }),
    step("turn", "call", "turn", { "turn.user_bot_latency_seconds": { doubleValue: "NaN" } }),
  ], "unknown_service");
  assert.deepEqual([sent.plain.input, sent.empty.input, sent.call.traceName], ["not json", "[null, 5]", "conversation"]);
  assert.deepEqual([sent["no-roles"].input, "deep" in sent], ['[{"type":"model_output","content":"Hi"}]', true]);
});

test("an error a LiveKit tool returned hides the same personal data as its output", async () => {
  const sent = await exportCall([step("tool", "turn", "function_tool", { "gen_ai.tool.name": "find", "lk.pii.function_tool.output": "No customer for ann@example.com", "lk.function_tool.is_error": true })]);
  assert.match(String(sent.tool.errorMessage), /^No customer for /);
  assert.doesNotMatch(JSON.stringify(sent.tool), /ann@example/);
});

test("tool steps made from a Pipecat call stay within the size of one request, and long ids take little memory", async () => {
  const calls = (request: number) => Array.from({ length: 25 }, (_, i) => `${request}-${i}-${"x".repeat(300)}`);
  const told = (request: number) => calls(request).flatMap((id) => [{ role: "assistant", tool_calls: [{ id, type: "function", function: { name: "look_up", arguments: "{}" } }] }, { role: "tool", tool_call_id: id, content: "39" }]);
  await exportPipecat([ask("first", 0, asked, "Hi"), ...Array.from({ length: 60 }, (_, i) => ask(`ask-${i}`, i + 1, told(i), "Hi"))]);
  assert.equal(g.__sent.length, 1000);
  assert.ok([...g.__strings.values()].join("").length < 200_000);
});

/** Sends what `jas export` sends for one short session: an agent with a model call, a tool call and a second model call. */
async function exportJas(scope: string, tool: Record<string, unknown> = {}) {
  const usage = { "gen_ai.operation.name": "chat", "gen_ai.request.model": "gpt-4o", "gen_ai.usage.input_tokens": 1000, "gen_ai.usage.output_tokens": 100, "gen_ai.usage.cache_write.input_tokens": 400 };
  const spans = [
    step("root", undefined, "invoke_agent jas", { "gen_ai.operation.name": "invoke_agent", "gen_ai.agent.name": "jas" }),
    step("model-1", "root", "chat gpt-4o", usage, { kind: 3 }),
    step("tool-1", "root", "execute_tool read", { "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "read", ...tool }),
    step("model-2", "root", "chat gpt-4o", usage, { kind: 3 }),
  ];
  await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ scope: { name: scope }, spans }] }] }),
  }) as never);
  return Object.fromEntries(g.__sent.map(({ data }) => [data.spanId, data])) as Record<string, Record<string, unknown> & { metadata: Record<string, unknown> }>;
}

test("a jas session sent without text keeps every step and counts each model call once", async () => {
  const sent = await exportJas("jas");
  assert.deepEqual(Object.values(sent).map((data) => [data.spanId, data.spanType, data.toolName, data.inputTokens]),
    [["root", "run_end", "", 0], ["model-1", "llm_call", "", 1000], ["tool-1", "tool_call", "read", 0], ["model-2", "llm_call", "", 1000]]);
  assert.equal(g.__sent.reduce((total, { data }) => total + Number(data.costUsd), 0), 0.007);
  assert.equal(sent["model-1"].metadata.cacheWriteTokens, 400);
  assert.ok(["model-1", "tool-1", "model-2"].every((id) => sent[id].metadata.contentRecorded === false));
});

test("a jas tool call sent with text shows its arguments and result", async () => {
  const sent = await exportJas("jas", { "gen_ai.tool.call.arguments": '{"path":"hello.txt"}', "gen_ai.tool.call.result": "hi" });
  assert.deepEqual([sent["tool-1"].input, sent["tool-1"].output, sent["tool-1"].metadata.contentRecorded], ['{"path":"hello.txt"}', "hi", undefined]);
});

test("another tracer's model calls without text keep their place, tokens and cost too", async () => {
  const sent = await exportJas("opentelemetry.instrumentation.openai_v2");
  assert.deepEqual(Object.values(sent).map((data) => [data.spanId, data.inputTokens]), [["root", 0], ["model-1", 1000], ["tool-1", 0], ["model-2", 1000]]);
  assert.equal(sent["model-1"].metadata.contentRecorded, false);
});

test("a tool call and a nested agent keep their place in the run without text, and add no tokens or cost", async () => {
  const chat = { "gen_ai.operation.name": "chat", "gen_ai.request.model": "gpt-4o", "gen_ai.usage.input_tokens": 1000, "gen_ai.usage.output_tokens": 100, "gen_ai.prompt": "May I refund it?" };
  const spans = [
    step("root", undefined, "invoke_agent refund_agent", { "gen_ai.operation.name": "invoke_agent" }),
    step("tool", "root", "execute_tool check_policy", { "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": "check_policy", "gen_ai.tool.call.arguments": '{"order":"A-1"}', "gen_ai.tool.call.result": "Allowed" }),
    step("agent", "tool", "invoke_agent policy_agent", { "gen_ai.operation.name": "invoke_agent", "gen_ai.request.model": "gpt-4o", "gen_ai.usage.input_tokens": 1000, "gen_ai.usage.output_tokens": 100 }),
    step("model", "agent", "chat gpt-4o", chat, { kind: 3 }),
    step("http", "model", "POST", {}),
  ];
  await POST(new Request("https://uncoil.test/api/otel", {
    method: "POST",
    headers: { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" },
    body: JSON.stringify({ resourceSpans: [{ scopeSpans: [{ scope: { name: "pydantic-ai" }, spans }] }] }),
  }) as never);
  const sent = Object.fromEntries(g.__sent.map(({ data }) => [data.spanId, data])) as Record<string, Record<string, unknown> & { metadata: Record<string, unknown> }>;
  assert.deepEqual(Object.keys(sent), ["root", "tool", "agent", "model"]);
  assert.deepEqual([sent.tool.spanType, sent.tool.input, sent.tool.output], ["tool_call", '{"order":"A-1"}', "Allowed"]);
  assert.deepEqual([sent.agent.inputTokens, sent.agent.costUsd, sent.agent.metadata.contentRecorded], [0, 0, false]);
  assert.equal(g.__sent.reduce((total, { data }) => total + Number(data.costUsd), 0), 0.0035);
});

/** A step of an agent's run that ran from one second to another. */
const ran = (spanId: string, parentSpanId: string | undefined, operation: string, from: number, to: number, extra: Record<string, unknown> = {}) => span({
  spanId, parentSpanId, startTimeUnixNano: at(from).startTimeUnixNano, endTimeUnixNano: at(to).startTimeUnixNano,
  attributes: operation ? [{ key: "gen_ai.operation.name", value: { stringValue: operation } }] : [], ...extra,
});
const session = (extra: Record<string, unknown> = {}) => ran("session", undefined, "", 0, 100, extra);
/** Sends the exports of one run from an empty memory and returns how its outermost step was stored. */
async function outcomeOf(...exports: Record<string, unknown>[][]) {
  g.__strings.clear(); g.__claims.clear(); g.__sent = [];
  for (const steps of exports) assert.equal((await exportSpans(steps)).status, 202);
  const { spanType, output } = g.__sent.find(({ data }) => data.spanId === "session")!.data;
  return [spanType, output];
}
const completed = ["run_end", ""];
const agentFailed = ["error", "The agent in this run failed."];
const noAnswer = ["error", "Every model call in this run failed."];

test("a run whose agent failed is failed when its outermost step has no status, in one export or several", async () => {
  const model = ran("model", "agent", "chat", 1, 2, down);
  const agent = ran("agent", "session", "invoke_agent", 0, 3, down);
  assert.deepEqual(await outcomeOf([model, agent, session()]), noAnswer);
  assert.deepEqual(await outcomeOf([model], [agent], [session()]), noAnswer);
  const firstTurn = ran("first-turn", "agent", "chat", 0, 1);
  assert.deepEqual(await outcomeOf([firstTurn], [model, agent], [session()]), agentFailed);
  const earlierAgent = ran("earlier", "session", "invoke_agent", -2, -1);
  const helper = ran("helper", "tool", "invoke_agent", 1, 2);
  assert.deepEqual(await outcomeOf([earlierAgent, helper, firstTurn, model, agent, session()]), agentFailed);
  const title = ran("title", "session", "chat", 1, 2);
  assert.deepEqual(await outcomeOf([title, model, agent, session()]), agentFailed);
});

test("an app that caught the error of its model is failed when no model call worked, whichever tracer reports it", async () => {
  const calls = { "openinference.span.kind": "LLM", "llm.request.type": "chat", "ai.operationId": "ai.streamText.doStream" };
  for (const [key, value] of Object.entries(calls)) {
    const call = (spanId: string, second: number, extra = {}) => ran(spanId, "session", "", second, second + 1, { attributes: [{ key, value: { stringValue: value } }], ...extra });
    assert.deepEqual(await outcomeOf([call("try-1", 1, down), call("try-2", 2, down)], [session()]), noAnswer, key);
    assert.deepEqual(await outcomeOf([call("try-1", 1, down), call("try-2", 2)], [session()]), completed, key);
    assert.deepEqual(await outcomeOf([call("answer", 1)], [call("title", 2, down)], [session()]), completed, key);
  }
  const request = ran("http", "session", "", 1, 2, { kind: 3, ...down });
  assert.deepEqual(await outcomeOf([request, session()]), completed);
});

test("a run that got past a failed agent stays completed", async () => {
  const model = ran("model", "agent", "chat", 1, 2, down);
  const agent = ran("agent", "session", "invoke_agent", 0, 3, down);
  const again = [ran("model-2", "agent-2", "chat", 4, 5), ran("agent-2", "session", "invoke_agent", 4, 6)];
  assert.deepEqual(await outcomeOf([model, agent, ...again, session()]), completed);
  assert.deepEqual(await outcomeOf([model, agent], again, [session()]), completed);
  const plainCall = ran("plain", "session", "chat", 4, 5);
  assert.deepEqual(await outcomeOf([model, agent, plainCall, session()]), completed);
  const mainAgent = [ran("question", "main", "chat", 0, 1), ran("main", "session", "invoke_agent", 0, 9)];
  assert.deepEqual(await outcomeOf([model, { ...agent, parentSpanId: "tool" }, ...mainAgent, session()]), completed);
  const helper = [ran("question", "session", "chat", -2, -1), model, { ...agent, parentSpanId: "ask-helper" }];
  assert.deepEqual(await outcomeOf([...helper, ran("send-email", "session", "execute_tool", 4, 5), session()]), completed);
  const besideIt = [ran("model-3", "agent-3", "chat", 0, 1), ran("agent-3", "session", "invoke_agent", 0, 2)];
  assert.deepEqual(await outcomeOf([model, agent, ...besideIt, session()]), completed);
});

test("a stopped agent, a step marked as OK and a run read without the cache are left as they were sent", async () => {
  const stopped = { status: { code: 2, message: "error receiving from stream: context canceled" } };
  const cancelled = { status: { code: 2 }, events: [{ name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "asyncio.exceptions.CancelledError" } }] }] };
  const aborted = { status: { code: 2, message: "Request was aborted." } };
  for (const end of [stopped, cancelled, aborted]) {
    assert.deepEqual(await outcomeOf([ran("model", "agent", "chat", 1, 2, end), ran("agent", "session", "invoke_agent", 0, 3, end), session()]), completed);
  }
  const failed = [ran("model", "agent", "chat", 1, 2, down), ran("agent", "session", "invoke_agent", 0, 3, down)];
  assert.deepEqual(await outcomeOf([...failed, session({ status: { code: 1 } })]), completed);
  g.__cacheDown = true;
  assert.deepEqual(await outcomeOf([...failed, session()]), completed);
});

test("a run failed for its dead model names the model call, also when a step ran after it", async () => {
  const text = { attributes: [{ key: "ai.input", value: { stringValue: "notes" } }] };
  const tool = ran("tool", "agent", "execute_tool", 1, 2, down);
  const id = "1234567890123456";
  const steps = [ran("first", "agent", "chat", 0, 1), tool, ran(id, "agent", "chat", 2, 3, down), ran("agent", "session", "invoke_agent", 0, 3, down)];
  const saved = ran("save", "session", "", 5, 6, text);
  const caught = { events: [{ name: "exception", attributes: [{ key: "exception.type", value: { stringValue: "CacheMiss" } }] }] };
  for (const list of [[...steps, saved, session()], [steps[2], saved, session(caught)]]) {
    assert.equal((await outcomeOf(list))[0], "error");
    assert.equal(g.__sent.find(({ data }) => data.spanId === "session")!.data.errorType, "run_failed");
    assert.equal(endingFailure(g.__sent.map(({ data }) => data) as never)?.step.spanId, id);
  }
});

test("a graph whose model died is failed though its tracer marks the outermost step as OK by itself", async () => {
  const kind = (value: string) => ({ attributes: [{ key: "openinference.span.kind", value: { stringValue: value } }] });
  const model = (spanId: string, second: number, extra = {}) => ran(spanId, "session", "", second, second + 1, { ...kind("LLM"), ...extra });
  const graph = session({ ...kind("CHAIN"), status: { code: 1 } });
  const helper = ran("helper_agent", "session", "", 3, 5, { ...kind("AGENT"), ...down });
  /** Sends every step in the scope of one tracer. */
  const outcomeIn = async (scope: string, steps: Record<string, unknown>[]) => {
    g.__strings.clear(); g.__claims.clear(); g.__sent = [];
    assert.equal((await exportSpans(steps, undefined, scope)).status, 202);
    return g.__sent.find(({ data }) => data.spanId === "session")!.data.spanType;
  };
  for (const scope of ["openinference.instrumentation.langchain", "@arizeai/openinference-instrumentation-langchain"]) {
    assert.equal(await outcomeIn(scope, [model("dead", 1, down), graph]), "error", scope);
    assert.equal(await outcomeIn(scope, [model("dead", 1, down), model("backup", 2), graph]), "run_end", "a backup answered");
    for (const went of ["TOOL", "RETRIEVER"]) assert.equal(await outcomeIn(scope, [model("dead", 1, down), ran("went-on", "session", "", 4, 5, kind(went)), graph]), "run_end", went);
    assert.equal(await outcomeIn(scope, [model("answer", 1), model("dead", 3, down), helper, graph]), "run_end", "a model answered");
  }
  assert.equal(await outcomeIn("my-app", [model("dead", 1, down), graph]), "run_end", "the app said OK");
});

test("the load step Docker Agent sends beside every run is no run of its own, unless it failed or has other steps", async () => {
  const scope = "github.com/docker/docker-agent/pkg/teamloader";
  const load = (traceId: string, extra: Record<string, unknown> = {}) => span({ traceId, spanId: `${traceId}-load`, parentSpanId: undefined, name: "teamloader.load", attributes: [], ...extra });
  const send = async (spans: Record<string, unknown>[]) => {
    g.__sent = []; g.__claims.clear();
    assert.equal((await exportSpans(spans, undefined, scope)).status, 202);
    return g.__sent.map(({ data }) => data.spanId);
  };
  const helper = load("remote", { spanId: "helper-load", parentSpanId: "remote-load" });
  const other = span({ traceId: "busy", spanId: "other", parentSpanId: "busy-load", attributes: [{ key: "input.value", value: { stringValue: "config" } }] });
  assert.deepEqual(await send([load("plain"), load("remote"), helper, load("broken", down), load("busy"), other]), ["broken-load", "busy-load", "other"]);
  assert.deepEqual(await send([load("mine", { name: "my.load" })]), ["mine-load"]);
  g.__stored = ["otel_split"];
  try { assert.deepEqual(await send([load("split")]), ["split-load"]); } finally { g.__stored = undefined; }
});

const attrs = (values: Record<string, string | number>) => Object.entries(values).map(([key, value]) => ({ key, value: typeof value === "number" ? { intValue: value } : { stringValue: value } }));
/** The step a web server sends for a request it answered. */
const webRequest = (traceId: string, method = "GET", status = 200, extra: Record<string, unknown> = {}) => span({
  traceId, spanId: `${traceId}-web`, parentSpanId: undefined, name: `${method} /${traceId}`, kind: 2,
  attributes: attrs({ "http.request.method": method, "http.response.status_code": status }), ...extra,
});
const inside = (traceId: string, spanId: string, values: Record<string, string>, extra: Record<string, unknown> = {}) =>
  span({ traceId, spanId, parentSpanId: `${traceId}-web`, name: spanId, attributes: attrs({ "input.value": "hi", ...values }), ...extra });
/** Sends one export with the steps of each tracer and returns the stored steps so far. */
async function exportScopes(scopes: Record<string, Record<string, unknown>[]>, service = "shop-api") {
  const resource = { attributes: attrs({ "service.name": service }) };
  const body = JSON.stringify({ resourceSpans: [{ resource, scopeSpans: Object.entries(scopes).map(([name, spans]) => ({ scope: { name }, spans })) }] });
  const headers = { authorization: "Bearer uncoil_sk_live_eu_test", "content-type": "application/json" };
  assert.equal((await POST(new Request("https://uncoil.test/api/otel", { method: "POST", headers, body }) as never)).status, 202);
  return Object.fromEntries(g.__sent.map(({ data }) => [data.spanId, data]));
}

test("a web request without an agent, model or tool step is no run, unless it failed, called a service or says more", async () => {
  for (const scope of ["fastapi", "opentelemetry.instrumentation.fastapi", "@opentelemetry/instrumentation-http", "next.js", "litellm"]) {
    g.__sent = []; g.__strings.clear(); g.__claims.clear();
    const step = inside("page", "endpoint", {}, { attributes: [], kind: 1 });
    const sent = await exportScopes({ [scope]: [
      step, webRequest("page"), webRequest("missing", "GET", 404), webRequest("form", "POST"),
      webRequest("down", "GET", 503), webRequest("raised", "POST", 500, { status: { code: 2 } }),
      webRequest("noted", "GET", 200, { attributes: attrs({ "http.request.method": "GET", "input.value": "hi" }) }),
      webRequest("called"), inside("called", "out", {}, { attributes: [], kind: 3 }),
    ] });
    assert.deepEqual(Object.keys(sent).sort(), ["called-web", "down-web", "noted-web", "raised-web"], scope);
  }
  g.__sent = [];
  assert.deepEqual(Object.keys(await exportScopes({ "my-app": [webRequest("own")] })), ["own-web"]);
});

test("an agent that goes on after its request was answered gets the request back, and a failed first try does not fail the run", async () => {
  g.__sent = []; g.__strings.clear(); g.__claims.clear();
  assert.deepEqual(await exportScopes({ fastapi: [webRequest("late", "POST", 200, { attributes: attrs({ "http.request.method": "POST", "url.query": "token=secret" }) })] }), {});
  const first = inside("late", "try-1", { "openinference.span.kind": "LLM" }, down);
  const sent = await exportScopes({ tracer: [first] });
  assert.deepEqual([sent["late-web"].spanType, sent["late-web"].traceName, sent["try-1"].spanType], ["run_end", "POST /late", "error"]);
  await exportScopes({ tracer: [inside("late", "try-2", { "openinference.span.kind": "LLM" })] });
  assert.deepEqual(g.__sent.map(({ data }) => data.spanId).sort(), ["late-web", "try-1", "try-2"]);
  assert.ok(![...g.__strings.values()].some((text) => text.includes("secret")), "the address and headers stay out of the cache");
});

test("a request that ends after an earlier export stored steps of its run is kept, and so is any request while the cache is down", async () => {
  g.__sent = []; g.__strings.clear(); g.__claims.clear();
  g.__stored = ["otel_stream"];
  try { assert.deepEqual(Object.keys(await exportScopes({ fastapi: [webRequest("stream")] })), ["stream-web"]); } finally { g.__stored = undefined; }
  // The steps are on their way to storage, so only the cache knows of them yet.
  await exportScopes({ tracer: [inside("race", "ask_model", { "openinference.span.kind": "LLM" })] });
  assert.equal((await exportScopes({ fastapi: [webRequest("race")] }))["race-web"].spanType, "run_end");
  g.__exchangeDown = true;
  try {
    assert.equal((await exportScopes({ fastapi: [webRequest("uncached")] }))["uncached-web"].spanType, "run_end");
    // These steps may belong to a request that was kept aside, so they are sent again.
    await assert.rejects(exportScopes({ tracer: [inside("lost", "ask_model", { "openinference.span.kind": "LLM" })] }), /503 !== 202/);
  } finally { g.__exchangeDown = false; }
});

test("a run inside a web request is named after its agent, or after the service for a Pipecat call", async () => {
  const nameOf = async (steps: Record<string, unknown>[], scope = "tracer", extra = {}) => {
    g.__sent = []; g.__strings.clear(); g.__claims.clear();
    return (await exportScopes({ [scope]: steps, fastapi: [webRequest("ask", "POST", 200, extra)] }))["ask-web"].traceName;
  };
  const helper = inside("ask", "helper", { "openinference.span.kind": "AGENT" }, { parentSpanId: "support_agent" });
  const agent = inside("ask", "support_agent", { "openinference.span.kind": "AGENT" });
  assert.equal(await nameOf([helper, agent]), "support_agent");
  assert.equal(await nameOf([inside("ask", "invoke_agent", { "gen_ai.operation.name": "invoke_agent", "gen_ai.agent.name": "refunds" }, down)]), "refunds");
  assert.equal(await nameOf([inside("ask", "invoke_agent", { "gen_ai.operation.name": "invoke_agent", "gen_ai.agent.name": "LangGraph" })]), "POST /ask");
  assert.equal(await nameOf([inside("ask", "chat", { "gen_ai.operation.name": "chat" })]), "POST /ask");
  assert.equal(await nameOf([agent], "tracer", { attributes: attrs({ "uncoil.trace.name": "mine" }) }), "mine");
  assert.equal(await nameOf([inside("ask", "turn", {})], "pipecat.turn"), "shop-api");
  // A streamed answer ends after its agent, which can be in an earlier export.
  g.__sent = []; g.__strings.clear(); g.__claims.clear();
  await exportScopes({ tracer: [agent] });
  assert.equal((await exportScopes({ fastapi: [webRequest("ask", "POST")] }))["ask-web"].traceName, "support_agent");
});

test("a failed step without a model is no failed model call, and the web request under a model call is", async () => {
  g.__sent = []; g.__strings.clear(); g.__claims.clear();
  const typeOf = (...steps: Record<string, unknown>[]) => classifyRun(steps as never, { status: "failed" });
  const sent = await exportScopes({ app: [span({ spanId: "load_config", name: "load_config", parentSpanId: undefined, attributes: [], ...down })] });
  assert.deepEqual([sent.load_config.modelId, typeOf(sent.load_config)?.type, typeOf(sent.load_config)?.evidence], ["", "other_error", "load_config failed with otel_error"]);
  const all = await exportScopes({ app: [
    span({ spanId: "model", parentSpanId: undefined, attributes: attrs({ "gen_ai.operation.name": "acompletion", "gen_ai.request.model": "gpt-4o" }), ...down }),
    span({ spanId: "http", parentSpanId: "model", name: "POST", kind: 3, attributes: [], ...down }),
  ] });
  const parsing = { ...all.http, traceName: "parse_answer" };
  assert.equal(typeOf({ ...all.model, spanType: "llm_call", errorType: "" }, parsing)?.evidence, "parse_answer failed with otel_error");
  assert.deepEqual([typeOf(all.model, all.http)?.type, typeOf(all.model, all.http)?.evidence], ["model_call_failed", "The call to gpt-4o failed with otel_error"]);
});
