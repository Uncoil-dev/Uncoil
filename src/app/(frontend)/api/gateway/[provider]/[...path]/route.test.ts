import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  project: null as unknown,
  paused: false,
  afterResponse: [] as Array<() => unknown>,
  spans: [] as Array<Record<string, unknown>>,
}));

// Outside a Next.js request there is no response to run after, so queue the work and run it by hand.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => { state.afterResponse.push(task); },
}));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query: vi.fn(async () => state.paused) }) }));
vi.mock("@/lib/api-keys", () => ({
  getWrongRegionApiKeyResponse: () => null,
  hashApiKey: (key: string) => `hash:${key}`,
  isUncoilApiKey: (key: string) => key.startsWith("uncoil_sk_live_"),
}));
vi.mock("@/lib/ingest-cache", () => ({ apiKeyProjectCache: new Map(), pausedKeyCache: { get: () => undefined, set: () => {} }, cachedProjectForKey: vi.fn(async () => state.project) }));
vi.mock("../../../ingest/route", () => ({
  POST: vi.fn(async (request: Request) => {
    state.spans.push(await request.json());
    return Response.json({ ok: true }, { status: 202 });
  }),
}));

import { POST } from "./route";

const KEY = "uncoil_sk_live_test";
const upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

function call(provider: string, path: string[], body: unknown, headers: Record<string, string> = {}) {
  const request = new Request(`http://localhost/api/gateway/${provider}/${path.join("/")}`, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", [`x-uncoil-key`]: KEY, ...headers },
  });
  return POST(request as never, { params: Promise.resolve({ provider, path }) });
}

function sse(events: unknown[]) {
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

async function finish(response: Response) {
  const text = await response.text();
  for (const task of state.afterResponse) await task();
  return text;
}

describe("AI gateway", () => {
  beforeEach(() => {
    state.project = { _id: "p1", modelPrices: [] };
    state.paused = false;
    state.afterResponse = [];
    state.spans = [];
    upstream.mockReset();
    vi.stubGlobal("fetch", upstream);
  });

  it("streams an Anthropic reply through and traces model, tokens, cost and caller", async () => {
    upstream.mockResolvedValue(sse([
      { type: "message_start", message: { model: "claude-sonnet-5-5", usage: { input_tokens: 1000, cache_read_input_tokens: 10_000, output_tokens: 1 } } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "Hel" } },
      { type: "content_block_delta", delta: { type: "text_delta", text: "lo" } },
      { type: "message_delta", usage: { output_tokens: 500 } },
    ]));
    const response = await call("anthropic", ["v1", "messages"], { model: "claude-sonnet-5-5", stream: true }, { "x-api-key": "sk-ant-user", "x-uncoil-user": "dana", cookie: "session=1" });
    expect(response.status).toBe(200);
    expect(await finish(response)).toContain("content_block_delta");

    const [url, init] = upstream.mock.calls[0];
    expect(String(url)).toBe("https://api.anthropic.com/v1/messages");
    const sent = new Headers(init.headers);
    expect(sent.get("x-api-key")).toBe("sk-ant-user");
    expect(sent.get("x-uncoil-key")).toBeNull();
    expect(sent.get("cookie")).toBeNull();

    const [call1, root] = state.spans;
    expect(call1).toMatchObject({ spanType: "llm_call", modelId: "claude-sonnet-5-5", inputTokens: 11_000, outputTokens: 500, output: "Hello", endUserId: "dana", parentSpanId: root.spanId, runId: root.runId });
    // 1,000 input + 10,000 cache reads + 500 output, at $2 / $0.10 / $10 per million.
    expect(call1.costUsd).toBeCloseTo((1_000 * 2 + 10_000 * 0.1 + 500 * 10) / 1_000_000, 10);
    expect(root.spanType).toBe("run_end");
    expect(JSON.stringify(state.spans)).not.toContain("sk-ant-user");
  });

  it("asks OpenAI for stream usage and records it", async () => {
    upstream.mockResolvedValue(sse([
      { model: "gpt-5", choices: [{ delta: { content: "Hi" } }] },
      { model: "gpt-5", choices: [], usage: { prompt_tokens: 40, completion_tokens: 2 } },
      "[DONE]",
    ]));
    await finish(await call("openai", ["v1", "chat", "completions"], { model: "gpt-5", stream: true }, { authorization: "Bearer sk-user" }));

    const [, init] = upstream.mock.calls[0];
    expect(JSON.parse(String(init.body)).stream_options).toEqual({ include_usage: true });
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer sk-user");
    expect(state.spans[0]).toMatchObject({ modelId: "gpt-5", inputTokens: 40, outputTokens: 2, output: "Hi" });
  });

  it("prices OpenAI cache reads and writes, which are part of the input count", async () => {
    const usage = { input_tokens: 15_000, output_tokens: 0, input_tokens_details: { cached_tokens: 4_000, cache_write_tokens: 3_000, cache_write_tokens_details: { ttl_30m_tokens: 2_000, ttl_12h_tokens: 1_000 } } };
    const send = async () => {
      state.spans = [];
      upstream.mockResolvedValue(Response.json({ model: "gpt-6.3-astra", usage }));
      await finish(await call("openai", ["v1", "responses"], { model: "gpt-6.3-astra" }, { authorization: "Bearer sk-user" }));
      return state.spans[0];
    };
    const span = await send();
    expect(span).toMatchObject({ inputTokens: 15_000, metadata: { cacheReadTokens: 4_000, cacheWriteTokens: 3_000 } });
    expect(span.costUsd).toBeCloseTo((8_000 * 8 + 4_000 * 0.4 + 2_000 * 10 + 1_000 * 20) / 1_000_000, 10);
    // A price the project saved without cache prices keeps charging every input token at the saved rate.
    state.project = { _id: "p1", modelPrices: [{ pattern: "gpt-6.3-astra", inputPerM: 8, outputPerM: 40 }] };
    expect((await send()).costUsd).toBeCloseTo(0.12, 10);
  });

  it("charges a long prompt the higher rate, and a saved price its one rate", async () => {
    const send = async () => {
      state.spans = [];
      upstream.mockResolvedValue(Response.json({ model: "claude-haiku-5-5", usage: { input_tokens: 20_000, cache_read_input_tokens: 100_000, output_tokens: 1_000 } }));
      await finish(await call("anthropic", ["v1", "messages"], { model: "claude-haiku-5-5" }));
      return state.spans[0].costUsd;
    };
    expect(await send()).toBeCloseTo((20_000 * 0.5 + 100_000 * 0.05 + 1_000 * 2.5) / 1_000_000, 10);
    state.project = { _id: "p1", modelPrices: [{ pattern: "claude-haiku-5-5", inputPerM: 0.1, outputPerM: 0.5, cacheReadPerM: 0.01 }] };
    expect(await send()).toBeCloseTo((20_000 * 0.1 + 100_000 * 0.01 + 1_000 * 0.5) / 1_000_000, 10);
  });

  it("charges twice for a Claude call in fast mode, whole or streamed", async () => {
    const usage = { input_tokens: 1_000, cache_read_input_tokens: 100_000, output_tokens: 1_000, speed: "fast" };
    const message = { model: "claude-opus-5-5", usage };
    const streamed = () => new Response(`data: ${JSON.stringify({ type: "message_start", message: { ...message, usage: { ...usage, output_tokens: 1 } } })}\n\ndata: ${JSON.stringify({ type: "message_delta", usage: { output_tokens: 1_000 } })}\n\n`, { headers: { "content-type": "text/event-stream" } });
    for (const reply of [() => Response.json(message), streamed]) {
      state.spans = [];
      upstream.mockResolvedValue(reply());
      await finish(await call("anthropic", ["v1", "messages"], { model: "claude-opus-5-5", speed: "fast" }));
      expect(state.spans[0].costUsd).toBeCloseTo((1_000 * 8 + 100_000 * 0.4 + 1_000 * 40) / 1_000_000, 10);
      // A model the project has no price for is priced on arrival, which needs to know about fast mode too.
      expect(state.spans[0].metadata).toMatchObject({ usage: { speed: "fast" } });
    }
  });

  it("records a refused call as a failed run and passes the provider's answer back", async () => {
    upstream.mockResolvedValue(Response.json({ error: { message: "invalid x-api-key" } }, { status: 401 }));
    const response = await call("anthropic", ["v1", "messages"], { model: "claude-opus-5-5" });
    expect(response.status).toBe(401);
    await finish(response);
    expect(state.spans).toHaveLength(1);
    expect(state.spans[0]).toMatchObject({ spanType: "error", errorType: "http_401" });
  });

  it("tells a paused key it is paused, without calling out", async () => {
    state.project = null;
    state.paused = true;
    const response = await call("openai", ["v1", "chat", "completions"], {});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "key_paused" });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses calls without an Uncoil key, and unknown providers or paths, without calling out", async () => {
    expect((await call("openai", ["v1", "models"], {}, { "x-uncoil-key": "" })).status).toBe(401);
    expect((await call("example", ["v1"], {})).status).toBe(404);
    expect((await call("openai", ["..", "v1"], {})).status).toBe(404);
    state.project = null;
    expect((await call("openai", ["v1", "responses"], {})).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });
});
