import { describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import Anthropic from "@anthropic-ai/sdk";
import { UncoilClient } from "../src/index";
import { isInsideWrapped, traced, wrapAnthropic, wrapOpenAI } from "../src/integrations/providers";

// These tests look at text that is only sent with this setting on. all-text.test.ts covers the default.
process.env.UNCOIL_CAPTURE_ALL_TEXT = "true";

function telemetry() {
  const sent: any[] = [];
  const client = new UncoilClient({ apiKey: "test-key" });
  client.ingest = vi.fn(async (data: any) => {
    sent.push({ ...data });
  }) as any;
  return { sent, client };
}

describe("traced", () => {
  it("adds include_usage for streaming openai chat calls only", () => {
    const { client } = telemetry();
    const call = vi.fn(() => ({ choices: [] }));
    traced("openai", "chat.completions.create", call, { model: "m", stream: true }, { client });
    expect(call.mock.calls[0][0].stream_options).toEqual({ include_usage: true });
    const other = vi.fn(() => ({}));
    traced("openai", "responses.create", other, { model: "m", stream: true }, { client });
    expect(other.mock.calls[0][0].stream_options).toBeUndefined();
    const explicit = vi.fn(() => ({}));
    traced("openai", "chat.completions.create", explicit, { stream: true, stream_options: { include_usage: false } }, { client });
    expect(explicit.mock.calls[0][0].stream_options.include_usage).toBe(false);
  });

  it("records an error and rethrows when the call throws, restoring the wrapped flag", () => {
    const { sent, client } = telemetry();
    expect(() =>
      traced("openai", "chat.completions.create", () => { throw new RangeError("bad"); }, { model: "m" }, { client }),
    ).toThrow("bad");
    expect(sent[0].errorType).toBe("RangeError");
    expect(isInsideWrapped()).toBe(false);
  });

  it("marks the call as wrapped while it runs", () => {
    const { client } = telemetry();
    let inside = false;
    traced("openai", "chat.completions.create", () => { inside = isInsideWrapped(); return {}; }, {}, { client });
    expect(inside).toBe(true);
    traced("openai", "chat.completions.create", () => { inside = isInsideWrapped(); return {}; }, {}, { client }, false);
    expect(inside).toBe(false);
  });

  it("builds anthropic system prompts into the captured input", () => {
    const { sent, client } = telemetry();
    traced("anthropic", "messages.create", () => ({}), { model: "c", system: "be brief", messages: [{ role: "user", content: "hi" }] }, { client });
    expect(sent[0].input).toEqual([
      { role: "system", content: "be brief" },
      { role: "user", content: "hi" },
    ]);
  });
});

describe("wrap clients", () => {
  it("records structured-output parse() calls like create()", async () => {
    const { sent, client } = telemetry();
    const result = { model: "real-model", choices: [{ message: { content: "{}" } }], usage: { prompt_tokens: 4, completion_tokens: 1 } };
    const wrapped = wrapOpenAI({ chat: { completions: { parse: vi.fn(async () => result) } }, responses: { parse: vi.fn(async () => result) } }, { client });
    await wrapped.chat.completions.parse({ model: "m", messages: [] });
    await wrapped.responses.parse({ model: "m", input: "hi" });
    const calls = sent.filter((span) => span.spanType === "llm_call");
    expect(calls).toHaveLength(2);
    expect(calls.map((span) => span.inputTokens)).toEqual([4, 4]);
  });

  it.each([
    ["https://api.groq.com/openai/v1", "groq"],
    ["https://api.mistral.ai/v1", "mistral"],
    ["https://api.together.ai/v1", "together"],
    ["https://api.together.xyz/v1", "together"],
    ["https://openrouter.ai/api/v1", "openrouter"],
    ["https://api.fireworks.ai/inference/v1", "fireworks"],
    ["https://api.deepseek.com", "deepseek"],
    ["https://api.x.ai/v1", "xai"],
    ["https://api.perplexity.ai", "perplexity"],
    ["http://localhost:11434/v1", "ollama"],
    ["http://127.0.0.1:11434/v1/", "ollama"],
    ["http://localhost:8000/v1", "openai"],
    ["https://api.openai.com/v1", "openai"],
    ["https://proxy.example.com/openrouter.ai/v1", "openai"],
  ])("labels an OpenAI client at %s as %s", async (baseURL, provider) => {
    const { sent, client } = telemetry();
    const create = vi.fn(async () => ({ choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
    const wrapped = wrapOpenAI({ baseURL, chat: { completions: { create } } }, { client });
    await wrapped.chat.completions.create({ model: "m", messages: [] });
    expect(sent[0].metadata.provider).toBe(provider);
    expect(sent[0].toolName).toBe(`${provider}.m`);
  });

  it("records usage and output from a resolved promise result", async () => {
    const { sent, client } = telemetry();
    const create = vi.fn(async () => ({
      model: "real-model",
      choices: [{ message: { content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 2 },
    }));
    const wrapped = wrapOpenAI({ chat: { completions: { create } } }, { client });
    await wrapped.chat.completions.create({ model: "m", messages: [] });
    expect(sent[0].modelId).toBe("real-model");
    expect(sent[0].inputTokens).toBe(3);
    expect(sent[0].outputTokens).toBe(2);
    expect(sent[0].metadata.finishReason).toBe("stop");
  });

  it("does not double wrap the same client and leaves other methods untouched", () => {
    const { client } = telemetry();
    const raw = { models: { list: () => "list" }, messages: { create: async () => ({}) } };
    const once = wrapAnthropic(raw, { client });
    expect(wrapAnthropic(once, { client })).toBe(once);
    expect(once.models.list()).toBe("list");
  });

  it("records an error when the wrapped call rejects", async () => {
    const { sent, client } = telemetry();
    const wrapped = wrapAnthropic(
      { messages: { create: async () => { throw new Error("rate limited"); } } },
      { client },
    );
    await expect(wrapped.messages.create({ model: "c", messages: [] })).rejects.toThrow("rate limited");
    expect(sent[0].errorMessage).toContain("rate limited");
  });

  it("collects text and usage from an async stream", async () => {
    const { sent, client } = telemetry();
    async function* events() {
      yield { type: "message_start", message: { model: "c", usage: { input_tokens: 5 } } };
      yield { type: "content_block_delta", delta: { text: "Hel" } };
      yield { type: "content_block_delta", delta: { text: "lo" } };
      yield { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 4 } };
    }
    const wrapped = wrapAnthropic({ messages: { create: async () => events() } }, { client });
    const stream: any = await wrapped.messages.create({ model: "c", messages: [], stream: true });
    for await (const _ of stream) void _;
    expect(sent[0].output).toBe("Hello");
    expect(sent[0].inputTokens).toBe(5);
    expect(sent[0].outputTokens).toBe(4);
    expect(sent[0].metadata.finishReason).toBe("end_turn");
    expect(sent[0].ttftMs).toBeGreaterThanOrEqual(0);
  });

  it("hands over a long streamed answer with its end, which is cut to size when it is sent", async () => {
    const { sent, client } = telemetry();
    async function* events() {
      for (let i = 0; i < 4_000; i++) yield { type: "content_block_delta", delta: { text: `word${i} ` } };
    }
    const wrapped = wrapAnthropic({ messages: { create: async () => events() } }, { client });
    for await (const _ of (await wrapped.messages.create({ model: "c", messages: [], stream: true })) as any) void _;
    expect(sent[0].output).toMatch(/^word0 .* word3999 $/);
  });

  it("records anthropic tool_use blocks from a reply and from a stream", async () => {
    const { sent, client } = telemetry();
    const reply = { model: "c", usage: { input_tokens: 1, output_tokens: 2 }, content: [{ type: "tool_use", id: "toolu_1", name: "get_weather", input: { city: "Paris" } }] };
    await wrapAnthropic({ messages: { create: async () => reply } }, { client }).messages.create({ model: "c", messages: [] });
    expect(sent[0].metadata.toolCalls).toEqual([{ id: "toolu_1", name: "get_weather", arguments: "{\"city\":\"Paris\"}" }]);
    async function* events() {
      yield { type: "message_start", message: { model: "c", usage: { input_tokens: 5 } } };
      yield { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_2", name: "lookup", input: {} } };
      yield { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"q\":" } };
      yield { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "\"x\"}" } };
      yield { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 9 } };
    }
    const wrapped = wrapAnthropic({ messages: { create: async () => events() } }, { client });
    const stream: any = await wrapped.messages.create({ model: "c", messages: [], stream: true });
    for await (const _ of stream) void _;
    const streamed = sent.filter((s: any) => s.spanType === "llm_call")[1];
    expect(streamed.metadata.toolCalls).toEqual([{ id: "toolu_2", name: "lookup", arguments: "{\"q\":\"x\"}" }]);
    expect(streamed.outputTokens).toBe(9);
  });

  it("records the tool calls of a streamed Responses API reply", async () => {
    const { sent, client } = telemetry();
    async function* events() {
      yield { type: "response.completed", response: { model: "m", usage: { input_tokens: 3, output_tokens: 2 }, output: [{ type: "reasoning" }, { type: "function_call", id: "fc_1", call_id: "call_1", name: "lookup", arguments: "{\"q\":1}" }] } };
    }
    const wrapped = wrapOpenAI({ responses: { create: async () => events() } }, { client });
    const stream: any = await wrapped.responses.create({ model: "m", input: "hi", stream: true });
    for await (const _ of stream) void _;
    expect(sent[0].metadata.toolCalls).toEqual([{ id: "call_1", name: "lookup", arguments: "{\"q\":1}" }]);
  });

  it("keeps the model reported at message_start when message_delta adds usage", async () => {
    const { sent, client } = telemetry();
    const costed: string[] = [];
    async function* events() {
      yield { type: "message_start", message: { model: "claude-sonnet-4-20250514", usage: { input_tokens: 5, cache_read_input_tokens: 3 } } };
      yield { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 4 } };
    }
    const wrapped = wrapAnthropic({ messages: { create: async () => events() } }, {
      client,
      calculateCost: ({ model }) => (costed.push(model), 0),
    });
    const stream: any = await wrapped.messages.create({ model: "claude-sonnet-4-latest", messages: [], stream: true });
    for await (const _ of stream) void _;
    expect(sent[0].modelId).toBe("claude-sonnet-4-20250514");
    expect(costed.at(-1)).toBe("claude-sonnet-4-20250514");
    expect(sent[0].inputTokens).toBe(8);
    expect(sent[0].outputTokens).toBe(4);
  });

  it("marks an openai stream aborted through its controller as cancelled even though iteration ends quietly", async () => {
    const { sent, client } = telemetry();
    const controller = new AbortController();
    // The OpenAI SDK ends iteration without throwing when the request is aborted.
    const stream = {
      controller,
      async *[Symbol.asyncIterator]() {
        yield { model: "m", choices: [{ delta: { content: "Hi" } }] };
        controller.abort();
      },
    };
    const wrapped = wrapOpenAI({ chat: { completions: { create: async () => stream } } }, { client });
    const result: any = await wrapped.chat.completions.create({ model: "m", messages: [], stream: true });
    for await (const _ of result) void _;
    expect(sent[0].output).toBe("Hi");
    expect(sent[0].errorType).toBe("AbortError");
    expect(sent[0].metadata.cancelled).toBe(true);
  });

  it("records streamed openai tool calls and tags replies cut off at the length limit", async () => {
    const { sent, client } = telemetry();
    async function* chunks() {
      yield { model: "g", choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "lookup", arguments: "{\"q\":" } }] } }] };
      yield { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "\"x\"}" } }] } }] };
      yield { choices: [{ delta: {}, finish_reason: "length" }] };
    }
    const wrapped = wrapOpenAI({ chat: { completions: { create: async () => chunks() } } }, { client });
    const stream = await wrapped.chat.completions.create({ model: "g", messages: [], stream: true });
    for await (const _ of stream) void _;
    expect(sent[0].metadata.toolCalls).toEqual([{ id: "c1", name: "lookup", arguments: "{\"q\":\"x\"}" }]);
    expect(sent[0].tags).toContain("truncated");
  });

  it("hands over null tool parts and events it cannot read, and records the rest", async () => {
    const { sent, client } = telemetry();
    const chunks = [
      { choices: [{ delta: { tool_calls: [null, { index: 0, id: "c1", function: { name: "lookup", arguments: "{}" } }] } }] },
      null,
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: Symbol("unreadable") } }] } }] },
      { choices: [{ delta: { content: "ok" } }] },
    ];
    const wrapped = wrapOpenAI({ chat: { completions: { create: async () => (async function* () { yield* chunks; })() } } }, { client });
    const seen: unknown[] = [];
    for await (const chunk of (await wrapped.chat.completions.create({ model: "g", messages: [], stream: true })) as AsyncIterable<unknown>) seen.push(chunk);
    expect(seen).toEqual(chunks);
    expect(sent[0]).toMatchObject({ output: "ok", metadata: { toolCalls: [{ id: "c1", name: "lookup", arguments: "{}" }] } });
    expect(sent[0].errorType).toBeUndefined();
  });

  it("keeps the text streamed so far when the provider sends an error event", async () => {
    const { sent, client } = telemetry();
    async function* events() {
      yield { type: "message_start", message: { model: "c", usage: { input_tokens: 5 } } };
      yield { type: "content_block_delta", delta: { text: "Partial" } };
      yield { type: "error", error: { type: "overloaded_error", message: "Overloaded" } };
    }
    const wrapped = wrapAnthropic({ messages: { create: async () => events() } }, { client });
    const stream = (await wrapped.messages.create({ model: "c", messages: [], stream: true })) as AsyncIterable<unknown>;
    for await (const _ of stream) void _;
    expect(sent[0]).toMatchObject({ output: "Partial", errorType: "overloaded_error", errorMessage: "Overloaded" });
  });
});

describe("the helpers of the Anthropic SDK", () => {
  const reply = { id: "msg_1", type: "message", role: "assistant", model: "claude-test", content: [{ type: "text", text: "done" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 8, output_tokens: 3 } };
  const events = [
    { type: "message_start", message: { ...reply, content: [], stop_reason: null, usage: { input_tokens: 8, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "done" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } },
    { type: "message_stop" },
  ];
  /** The real client on a fake network. `sentEvents` is how many events a streamed reply has before it stops. */
  const real = (sentEvents = events.length) => new Anthropic({
    apiKey: "fake", maxRetries: 0,
    fetch: async (_url: any, request: any) => JSON.parse(request.body).stream
      ? new Response(events.slice(0, sentEvents).map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } })
      : new Response(JSON.stringify(reply), { headers: { "content-type": "application/json" } }),
  });
  const ask = { model: "claude-test", max_tokens: 5, messages: [{ role: "user" as const, content: "hi" }] };
  const calls = (sent: any[]) => sent.filter((step) => step.spanType === "llm_call");
  const right = { modelId: "claude-test", inputTokens: 8, outputTokens: 3 };

  it.each<[string, (client: Anthropic) => PromiseLike<unknown>]>([
    ["messages.parse", (claude) => claude.messages.parse(ask)],
    ["beta.messages.parse", (claude) => claude.beta.messages.parse(ask)],
    ["withOptions", (claude) => claude.withOptions({ timeout: 1000 }).messages.create(ask)],
    ["beta.messages.toolRunner", (claude) => claude.beta.messages.toolRunner({ ...ask, tools: [] })],
  ])("records %s once", async (_name, call) => {
    const { sent, client } = telemetry();
    await call(wrapAnthropic(real(), { client }));
    expect(calls(sent)).toHaveLength(1);
    expect(calls(sent)[0]).toMatchObject(right);
  });

  it("records a streamed tool runner without taking anything from its reader", async () => {
    const { sent, client } = telemetry();
    const seen: string[] = [];
    for await (const turn of wrapAnthropic(real(), { client }).beta.messages.toolRunner({ ...ask, tools: [], stream: true }))
      for await (const event of turn) seen.push(event.type);
    expect(seen).toEqual(events.map((event) => event.type));
    expect(calls(sent)).toHaveLength(1);
    expect(calls(sent)[0]).toMatchObject({ ...right, output: "done" });
    expect(calls(sent)[0].errorType).toBeUndefined();
  });

  it("follows a streamed reply that a custom fetch returns as a Node stream", async () => {
    const { sent, client } = telemetry();
    const claude = real();
    const web = (claude as any).fetch;
    (claude as any).fetch = async (...args: any[]) => {
      const response = await web(...args);
      return { ok: true, status: 200, headers: response.headers, body: Readable.from([Buffer.from(await response.text())]) };
    };
    const reply = await wrapAnthropic(claude, { client }).beta.messages.thread({ model: "claude-test", max_tokens: 5 }).stream({ role: "user", content: "hi" }).finalMessage();
    expect(reply.content).toMatchObject([{ text: "done" }]);
    expect(calls(sent)).toHaveLength(1);
    expect(calls(sent)[0]).toMatchObject({ ...right, output: "done" });
    expect(calls(sent)[0].errorType).toBeUndefined();
  });

  it("records a stream the app stops before the reply starts as cancelled", async () => {
    const { sent, client } = telemetry();
    const stream = wrapAnthropic(real(), { client }).beta.messages.thread({ model: "claude-test", max_tokens: 5 }).stream({ role: "user", content: "hi" });
    stream.abort();
    await stream.done().catch(() => {});
    await vi.waitFor(() => expect(calls(sent)).toHaveLength(1));
    expect(calls(sent)[0]).toMatchObject({ errorType: "AbortError", metadata: { cancelled: true } });
  });

  it("records a streamed tool runner turn that is cut off as failed, with the text so far", async () => {
    const { sent, client } = telemetry();
    const run = async () => {
      for await (const turn of wrapAnthropic(real(3), { client }).beta.messages.toolRunner({ ...ask, tools: [], stream: true }))
        for await (const _ of turn) void _;
    };
    await run().catch(() => {});
    expect(calls(sent)).toHaveLength(1);
    expect(calls(sent)[0]).toMatchObject({ output: "done", errorMessage: "The stream ended before the reply was complete" });
  });
});
