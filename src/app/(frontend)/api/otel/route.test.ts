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
    export const inngest = {
      send: async (event) => {
        globalThis.__inFlight++;
        globalThis.__maxInFlight = Math.max(globalThis.__maxInFlight, globalThis.__inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        globalThis.__inFlight--;
        globalThis.__sent.push(event);
      },
    };`,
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
const g = globalThis as unknown as { __sent: { name: string; data: Record<string, unknown> }[]; __inFlight: number; __maxInFlight: number };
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
  g.__inFlight = 0;
  g.__maxInFlight = 0;
});

test("spans in one export are queued together, not one round trip after another", async () => {
  const response = await exportSpans([span({ spanId: "a" }), span({ spanId: "b" }), span({ spanId: "c" })]);

  assert.deepEqual(await response.json(), { ok: true, accepted: 3, failed: 0 });
  assert.equal(g.__maxInFlight, 3);
  assert.deepEqual(g.__sent.map((event) => event.data.spanId).sort(), ["a", "b", "c"]);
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

test("gen_ai.response.model names the model when no request model is sent, and the request model still wins", async () => {
  const input = { key: "ai.input", value: { stringValue: "hi" } };
  const system = { key: "gen_ai.system", value: { stringValue: "openai" } };
  const request = { key: "gen_ai.request.model", value: { stringValue: "gpt-4o" } };
  const response = { key: "gen_ai.response.model", value: { stringValue: "gpt-4o-2024-08-06" } };
  await exportSpans([
    span({ spanId: "a", parentSpanId: "root", kind: 3, attributes: [system, response, input] }),
    span({ spanId: "b", parentSpanId: "root", kind: 3, attributes: [response, request, input] }),
    span({ spanId: "root" }),
  ]);

  assert.deepEqual(g.__sent.slice(0, 2).map((event) => event.data.modelId), ["gpt-4o-2024-08-06", "gpt-4o"]);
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
