import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, traceAgent, uncoilMiddleware } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
const model = { provider: "openai.chat", modelId: "gpt-test" };
type Sent = Record<string, unknown>;
let sent: Sent[] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));
const llmSpans = () => sent.filter((s) => s.spanType === "llm_call");
const middleware = () => uncoilMiddleware({ client: new UncoilClient({ apiKey: KEY }) });

function streamOf(parts: unknown[]) {
  return async () => ({ stream: new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } }) });
}

async function drain(stream: ReadableStream) {
  const reader = stream.getReader();
  while (!(await reader.read()).done);
}

describe("uncoilMiddleware wrapStream", () => {
  it("joins delta and older textDelta parts into the recorded output", async () => {
    const parts = [
      { type: "text-delta", delta: "Hel" },
      { type: "text-delta", textDelta: "lo" },
      { type: "text-delta", delta: "!" },
    ];
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: streamOf(parts) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()).toHaveLength(1);
    expect(llmSpans()[0].output).toBe("Hello!");
    expect(llmSpans()[0].errorType).toBeUndefined();
  });

  it("records usage from a finish part with older field names", async () => {
    const parts = [
      { type: "text-delta", delta: "ok" },
      { type: "finish", usage: { promptTokens: 11, completionTokens: 7 } },
    ];
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: streamOf(parts) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()[0]).toMatchObject({ output: "ok", inputTokens: 11, outputTokens: 7 });
  });

  it("records the finish reason and tool call names from the stream", async () => {
    const parts = [
      { type: "tool-call", toolName: "search", input: "{}" },
      { type: "finish", finishReason: "tool-calls", usage: { inputTokens: 3, outputTokens: 2 } },
    ];
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: streamOf(parts) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()[0].metadata).toMatchObject({ finishReason: "tool-calls", toolCalls: ["search"] });
    expect(llmSpans()[0]).toMatchObject({ inputTokens: 3, outputTokens: 2 });
  });

  it("records the step as failed when an error part arrives", async () => {
    const parts = [
      { type: "text-delta", delta: "part" },
      { type: "error", error: new Error("upstream broke") },
    ];
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: streamOf(parts) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()).toHaveLength(1);
    expect(llmSpans()[0]).toMatchObject({ output: "part", errorType: "Error", errorMessage: "upstream broke" });
  });

  it("keeps the tool calls seen before an error part on the failed step", async () => {
    const parts = [
      { type: "tool-call", toolName: "search" },
      { type: "error", error: new Error("upstream broke") },
    ];
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: streamOf(parts) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()[0]).toMatchObject({ errorMessage: "upstream broke" });
    expect(llmSpans()[0].metadata).toMatchObject({ toolCalls: ["search"] });
  });

  it("records a cancelled stream as aborted", async () => {
    const source = new ReadableStream({ start(c) { c.enqueue({ type: "text-delta", delta: "half" }); } });
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: async () => ({ stream: source }) });
    const reader = streamed.stream.getReader();
    await reader.read();
    await reader.cancel();
    await flush();
    expect(llmSpans()[0]).toMatchObject({ output: "half", errorType: "AbortError" });
    expect(llmSpans()[0].metadata).toMatchObject({ cancelled: true });
  });
});

// streamText hands a model error to onError and ends its text stream normally, so the agent itself never throws.
describe("a run whose streamed answer never came", () => {
  const fails = async () => { throw new Error("model is down"); };
  const breaks = streamOf([{ type: "error", error: new Error("model is down") }]);
  const works = streamOf([{ type: "text-delta", delta: "hi" }]);
  const stream = async (doStream: () => Promise<any>, params = {}) => {
    try { await drain((await middleware().wrapStream({ model, params, doStream })).stream); } catch { /* as streamText does */ }
  };
  const root = async (agent: () => unknown) => {
    const answer = await (traceAgent(agent as () => Promise<unknown>, { apiKey: KEY, name: "bot" })() as unknown);
    if (answer instanceof Response) await answer.text();
    else if (answer && typeof answer === "object") for await (const _ of answer as AsyncIterable<unknown>);
    await flush();
    return sent.find((s) => s.toolName === "bot")!;
  };
  const chat = (...parts: object[]) => new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(""), { headers: { "Content-Type": "text/event-stream" } });

  it.each([
    ["the call fails and the text is empty", async () => { await stream(fails); return ""; }],
    ["the call fails and nothing is returned", async () => { await stream(fails); }],
    ["the stream breaks", async () => { await stream(breaks); return ""; }],
    ["the provider sends its error as a plain object", async () => { await stream(streamOf([{ type: "error", error: { message: "model is down", type: "server_error" } }])); }],
    ["a generator yields nothing", async function* () { await stream(fails); yield ""; }],
    ["a chat response carries the error", async () => { await stream(fails); return chat({ type: "start" }, { type: "error", errorText: "An error occurred." }); }],
  ])("is failed when %s", async (_name, agent) => {
    expect(await root(agent)).toMatchObject({ spanType: "error", errorMessage: "model is down" });
  });

  it.each([
    ["a retry worked", async () => { await stream(fails); await stream(works); return ""; }],
    ["a generate call after it worked", async () => { await stream(fails); await middleware().wrapGenerate({ model, params: {}, doGenerate: async () => ({ text: "hi" }) }); }],
    ["the user stopped it", async () => { await stream(fails, { abortSignal: AbortSignal.abort() }); return ""; }],
    ["the agent has another answer", async () => { await stream(fails); return "Please try again later."; }],
    ["a chat response has text", async () => { await stream(fails); return chat({ type: "text-delta", delta: "Please try again later." }); }],
  ])("is not failed when %s", async (_name, agent) => {
    expect((await root(agent)).spanType).toBe("run_end");
  });
});

describe("uncoilMiddleware cached tokens", () => {
  const anthropic = { anthropic: { cacheCreationInputTokens: 3 } };
  it.each([
    ["AI SDK v5 Claude", "anthropic.messages", { inputTokens: 8, outputTokens: 5, cachedInputTokens: 4 }, anthropic],
    ["AI SDK v5 Claude on Vertex", "vertex.anthropic.messages", { inputTokens: 8, outputTokens: 5, cachedInputTokens: 4 }, anthropic],
    ["AI SDK v5 Bedrock", "amazon-bedrock", { inputTokens: 8, outputTokens: 5, cachedInputTokens: 4 }, { bedrock: { usage: { cacheWriteInputTokens: 3 } } }],
    ["AI SDK v4 Claude", "anthropic.messages", { promptTokens: 8, completionTokens: 5 }, { anthropic: { cacheCreationInputTokens: 3, cacheReadInputTokens: 4 } }],
    ["AI SDK v6 Claude, total included", "anthropic.messages", { inputTokens: { total: 15, noCache: 8, cacheRead: 4, cacheWrite: 3 }, outputTokens: { total: 5 } }, anthropic],
  ])("counts them once in the input: %s", async (_name, provider, usage, providerMetadata) => {
    const claude = { provider, modelId: "claude-test" };
    await middleware().wrapGenerate({ model: claude, params: {}, doGenerate: async () => ({ text: "hi", usage, providerMetadata }) });
    const streamed = await middleware().wrapStream({ model: claude, params: {}, doStream: streamOf([{ type: "finish", usage, providerMetadata }]) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()).toHaveLength(2);
    for (const span of llmSpans())
      expect(span).toMatchObject({ inputTokens: 15, outputTokens: 5, metadata: { usage: { input_token_details: { cache_read: 4, cache_write: 3 } } } });
  });

  it("does not add them for OpenAI, whose input already has them", async () => {
    await middleware().wrapGenerate({ model, params: {}, doGenerate: async () => ({ text: "hi", usage: { inputTokens: 15, outputTokens: 5, cachedInputTokens: 4 } }) });
    await flush();
    expect(llmSpans()[0]).toMatchObject({ inputTokens: 15, outputTokens: 5 });
  });
});

describe("uncoilMiddleware wrapGenerate", () => {
  it("maps promptTokens and completionTokens to input and output tokens", async () => {
    await middleware().wrapGenerate({
      model,
      params: {},
      doGenerate: async () => ({ text: "hi", usage: { promptTokens: 9, completionTokens: 3 } }),
    });
    await flush();
    expect(llmSpans()[0]).toMatchObject({ output: "hi", inputTokens: 9, outputTokens: 3 });
  });

  it("records tool call names and finish reason from a generate result", async () => {
    await middleware().wrapGenerate({
      model,
      params: {},
      doGenerate: async () => ({
        content: [{ type: "tool-call", toolName: "search" }, { type: "tool-call", toolName: "fetch" }],
        finishReason: "tool-calls",
      }),
    });
    await middleware().wrapGenerate({
      model,
      params: {},
      doGenerate: async () => ({ text: "", toolCalls: [{ toolName: "lookup" }] }),
    });
    await flush();
    expect(llmSpans()[0].metadata).toMatchObject({ finishReason: "tool-calls", toolCalls: ["search", "fetch"] });
    expect(llmSpans()[1].metadata).toMatchObject({ toolCalls: ["lookup"] });
  });

  it("records the unified finish reason as a string when the AI SDK reports { unified, raw }", async () => {
    await middleware().wrapGenerate({
      model,
      params: {},
      doGenerate: async () => ({ content: [{ type: "text", text: "cut" }], finishReason: { unified: "length", raw: "max_tokens" } }),
    });
    const parts = [{ type: "text-delta", delta: "ok" }, { type: "finish", finishReason: { unified: "stop", raw: "end_turn" } }];
    const streamed = await middleware().wrapStream({ model, params: {}, doStream: streamOf(parts) });
    await drain(streamed.stream);
    await flush();
    expect(llmSpans()[0].metadata.finishReason).toBe("length");
    expect(llmSpans()[0].tags).toContain("truncated");
    expect(llmSpans()[1].metadata.finishReason).toBe("stop");
    expect(llmSpans()[1].tags).toBeUndefined();
  });

  it("joins only the text parts of a content array", async () => {
    await middleware().wrapGenerate({
      model,
      params: {},
      doGenerate: async () => ({
        content: [
          { type: "text", text: "one " },
          { type: "tool-call", toolName: "search" },
          { type: "text", text: "two" },
        ],
      }),
    });
    await flush();
    expect(llmSpans()[0].output).toBe("one two");
  });
});
