import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { StateGraph, Annotation } from "@langchain/langgraph";
import { DynamicTool } from "@langchain/core/tools";
import {
  wrapOpenAI,
  wrapAnthropic,
  UncoilClient,
  UncoilLangGraphHandler,
  span,
  init,
  uninit,
  GuardStopError,
} from "../src/index";

// These tests look at text that is only sent with this setting on. all-text.test.ts covers the default.
process.env.UNCOIL_CAPTURE_ALL_TEXT = "true";
const records: any[] = [];
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => {
  records.push({ ...data });
});
beforeEach(() => records.splice(0));
const json = (body: any) =>
  new Response(JSON.stringify(body), {
    headers: {
      "content-type": "application/json",
      "x-request-id": "request-id",
    },
  });
const completion = {
  id: "chat-1",
  object: "chat.completion",
  created: 1,
  model: "test-model",
  choices: [
    {
      index: 0,
      message: { role: "assistant", content: "ok" },
      finish_reason: "stop",
    },
  ],
  usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
};
const eventStream = (events: any[], anthropic = false) =>
  new Response(
    events
      .map(
        (e) =>
          `${anthropic ? `event: ${e.type}\n` : ""}data: ${JSON.stringify(e)}\n\n`,
      )
      .join("") + (anthropic ? "" : "data: [DONE]\n\n"),
    { headers: { "content-type": "text/event-stream" } },
  );
describe("standalone span integration",()=>{it("keeps provider calls in their manually opened root",async()=>{const ai=wrapOpenAI(new OpenAI({apiKey:"fake",fetch:async()=>json(completion)}),{client:telemetry});await span("manual",()=>ai.chat.completions.create({model:"test-model",messages:[]}),{root:true,client:telemetry});expect(records).toHaveLength(2);expect(records[0].runId).toBe(records[1].runId);expect(records[0].parentSpanId).toBe(records[1].spanId);expect(records[0].runId).not.toBe("unknown");});});
describe("official SDK provider wrappers", () => {
  it("preserves OpenAI response helpers and records measured usage once", async () => {
    const original = new OpenAI({
      apiKey: "fake-provider-key",
      fetch: vi.fn(async () => json(completion)),
    });
    const ai = wrapOpenAI(original, {
      client: telemetry,
      calculateCost: () => 0.002,
    });
    const full = await ai.chat.completions
      .create({ model: "test-model", messages: [] })
      .withResponse();
    expect(full.data).toMatchObject(completion);
    expect(full.response.headers.get("x-request-id")).toBe("request-id");
    expect(records).toHaveLength(2);
    expect(records.find((r) => r.spanType === "llm_call")).toMatchObject({
      inputTokens: 12,
      outputTokens: 4,
      costUsd: 0.002,
    });
    expect(records[0].runId).not.toBe("unknown");
  });
  it("does not consume raw responses before the caller", async () => {
    const ai = wrapOpenAI(
      new OpenAI({ apiKey: "fake", fetch: async () => json(completion) }),
      { client: telemetry },
    );
    const response = await ai.chat.completions
      .create({ model: "test-model", messages: [] })
      .asResponse();
    expect(await response.json()).toMatchObject(completion);
  });
  it("records streaming usage and TTFT without mutating options, and keeps the usage it asked for to itself", async () => {
    const { usage: _usage, ...rest } = completion;
    const chunk = {
      ...rest,
      object: "chat.completion.chunk",
      choices: [{ index: 0, delta: { content: "ok" }, finish_reason: null }],
    };
    const chunks = [{ ...chunk, usage: null }, { ...completion, choices: [] }];
    const fetcher = vi.fn(async () => eventStream(chunks));
    const ai = wrapOpenAI(new OpenAI({ apiKey: "fake", fetch: fetcher }), {
      client: telemetry,
    });
    const params = { model: "test-model", messages: [], stream: true as const };
    const stream = await ai.chat.completions.create(params);
    const seen = [];
    for await (const chunk of stream) seen.push(chunk);
    expect(seen).toEqual([chunk]);
    expect(params).not.toHaveProperty("stream_options");
    expect(records[0]).toMatchObject({ inputTokens: 12, outputTokens: 4 });
    expect(records[0].ttftMs).toBeGreaterThanOrEqual(0);
  });
  it("marks early iterator cancellation once and preserves errors", async () => {
    const ai = wrapOpenAI(
      new OpenAI({
        apiKey: "fake",
        fetch: async () =>
          eventStream([
            { ...completion, choices: [{ index: 0, delta: { content: "a" } }] },
            { ...completion, choices: [{ index: 0, delta: { content: "b" } }] },
          ]),
      }),
      { client: telemetry },
    );
    for await (const chunk of await ai.chat.completions.create({
      model: "test-model",
      messages: [],
      stream: true,
    })) {
      expect(chunk).toBeDefined();
      break;
    }
    expect(records[0]).toMatchObject({
      errorType: "AbortError",
      metadata: { cancelled: true },
    });
    expect(records).toHaveLength(2);
  });
  it("rethrows the exact provider error and records failure without secrets", async () => {
    const error = new Error("bad sk-proj-abcdefghijklmnopqrstuvwxyz123456");
    const original = {
      chat: { completions: { create: () => Promise.reject(error) } },
    };
    const ai = wrapOpenAI(original, { client: telemetry });
    await expect(ai.chat.completions.create()).rejects.toBe(error);
    expect(records[0].errorMessage).not.toContain("abcdefghijklmnopqrstuvwxyz");
  });
  it("supports OpenAI Responses and concurrent parent contexts", async () => {
    const ai = wrapOpenAI(
      new OpenAI({
        apiKey: "fake",
        fetch: async () =>
          json({
            id: "resp",
            object: "response",
            model: "test-model",
            output: [],
            usage: { input_tokens: 8, output_tokens: 3 },
          }),
      }),
      { client: telemetry },
    );
    await Promise.all(
      ["a", "b"].map((runId) =>
        span(
          "agent",
          async () => ai.responses.create({ model: "test-model", input: "x" }),
          { client: telemetry, runId, root: true },
        ),
      ),
    );
    const children = records.filter((r) => r.spanType === "llm_call");
    expect(children).toHaveLength(2);
    for (const child of children)
      expect(
        records.some(
          (r) => r.spanId === child.parentSpanId && r.runId === child.runId,
        ),
      ).toBe(true);
  });
  it("preserves Anthropic helper streaming and finalMessage", async () => {
    const events = [
      {
        type: "message_start",
        message: {
          id: "msg",
          type: "message",
          role: "assistant",
          model: "test-model",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 20, output_tokens: 0, cache_creation_input_tokens: 10, cache_read_input_tokens: 30 },
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "ok" },
      },
      { type: "content_block_stop", index: 0 },
      {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { input_tokens: null, cache_creation_input_tokens: null, cache_read_input_tokens: null, output_tokens: 5 },
      },
      { type: "message_stop" },
    ];
    const ai = wrapAnthropic(
      new Anthropic({
        apiKey: "fake",
        fetch: async () => eventStream(events, true),
      }),
      { client: telemetry },
    );
    const stream = ai.messages.stream({
      model: "test-model",
      max_tokens: 10,
      messages: [{ role: "user", content: "x" }],
    });
    const message = await stream.finalMessage();
    await stream.done();
    expect(message.content).toEqual([{ type: "text", text: "ok" }]);
    expect(records[0]).toMatchObject({ inputTokens: 60, outputTokens: 5 });
  });
  it("is idempotent and telemetry failures never affect the provider", async () => {
    const bad = new UncoilClient();
    bad.ingest = () => {
      throw Error("telemetry offline");
    };
    const original = {
      chat: { completions: { create: async () => completion } },
    };
    const ai = wrapOpenAI(original, { client: bad });
    expect(wrapOpenAI(ai)).toBe(ai);
    expect(await ai.chat.completions.create()).toEqual(completion);
  });
});
describe("real LangGraph callbacks", () => {
  it("records real graph/node/tool parentage without mandatory framework imports", async () => {
    const handler = new UncoilLangGraphHandler({
      client: telemetry,
      name: "graph-test",
    });
    const tool = new DynamicTool({
      name: "lookup",
      description: "lookup",
      func: async (input) => `found ${input}`,
    });
    const State = Annotation.Root({ value: Annotation<string> });
    const graph = new StateGraph(State)
      .addNode("search", async (state, config) => ({
        value: await tool.invoke(state.value, config),
      }))
      .addEdge("__start__", "search")
      .addEdge("search", "__end__")
      .compile();
    const result = await graph.invoke({ value: "x" }, { callbacks: [handler] });
    expect(result.value).toBe("found x");
    expect(records.some((r) => r.spanType === "run_end")).toBe(true);
    const child = records.find((r) => r.toolName === "lookup");
    expect(child).toBeTruthy();
    expect(
      records.some(
        (r) => r.spanId === child.parentSpanId && r.runId === child.runId,
      ),
    ).toBe(true);
  });
});

describe("the app's own calls inside a LangGraph node", () => {
  const State = Annotation.Root({ value: Annotation<string>({ reducer: (_, next) => next, default: () => "" }) });
  const ask = (ai: OpenAI) => ai.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: "hi" }] });
  const ai = () => new OpenAI({ apiKey: "fake", fetch: async () => json(completion) });
  const parentOf = (record: any) => records.find((r) => r.runId === record.runId && r.spanId === record.parentSpanId)?.toolName;
  const named = (name: string) => records.find((r) => r.toolName === name);

  it("records a wrapped call and a span under their own node, also in parallel nodes", async () => {
    const client = wrapOpenAI(ai(), { client: telemetry });
    const graph = new StateGraph(State)
      .addNode("asks", async () => { await ask(client); return {}; })
      .addNode("looks", async () => { await span("lookup", () => ask(client), { type: "tool", client: telemetry }); return {}; })
      .addEdge("__start__", "asks").addEdge("__start__", "looks")
      .compile();
    await graph.invoke({ value: "x" }, { callbacks: [new UncoilLangGraphHandler({ client: telemetry })] });
    expect(new Set(records.map((r) => r.runId)).size).toBe(1);
    expect(records.filter((r) => r.spanType === "run_end")).toHaveLength(1);
    expect(records.filter((r) => r.spanType === "llm_call").map(parentOf).sort()).toEqual(["asks", "lookup"]);
    expect(parentOf(named("lookup"))).toBe("looks");
  });

  it("keeps the graph under an enclosing span and the call under its node", async () => {
    const client = wrapOpenAI(ai());
    const graph = new StateGraph(State).addNode("asks", async () => { await ask(client); return {}; }).addEdge("__start__", "asks").compile();
    await span("outer", async () => {
      await graph.invoke({ value: "x" }, { callbacks: [new UncoilLangGraphHandler()] });
      await ask(client);
    }, { client: telemetry, root: true });
    expect(new Set(records.map((r) => r.runId)).size).toBe(1);
    expect(records.filter((r) => r.spanType === "llm_call").map(parentOf)).toEqual(["asks", "outer"]);
  });

  it("leaves a call outside the graph in a run of its own", async () => {
    const client = wrapOpenAI(ai(), { client: telemetry });
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const graph = new StateGraph(State).addNode("waits", async () => { await waiting; return {}; }).addEdge("__start__", "waits").compile();
    const running = graph.invoke({ value: "x" }, { callbacks: [new UncoilLangGraphHandler({ client: telemetry })] });
    await ask(client);
    release();
    await running;
    expect(named("openai.test-model").runId).not.toBe(named("waits").runId);
  });
});

describe("LangGraph inside a manual root",()=>{it("inherits the enclosing run and parent",async()=>{const handler=new UncoilLangGraphHandler({client:telemetry});await span("outer",()=>{handler.handleChainStart({}, {}, "graph-id");handler.handleChainEnd({},"graph-id");},{client:telemetry,root:true});expect(records).toHaveLength(2);expect(records[0].runId).toBe(records[1].runId);expect(records[0].parentSpanId).toBe(records[1].spanId);expect(records[0].spanType).toBe("agent");});});

describe("Anthropic cache token accounting",()=>{it("includes cache reads/writes in total input while preserving raw usage",async()=>{const usage={input_tokens:8,output_tokens:3,cache_creation_input_tokens:20,cache_read_input_tokens:30};const client=wrapAnthropic(new Anthropic({apiKey:"fake",fetch:async()=>json({id:"msg",type:"message",role:"assistant",model:"test-model",content:[{type:"text",text:"ok"}],stop_reason:"end_turn",stop_sequence:null,usage})}),{client:telemetry});await client.messages.create({model:"test-model",max_tokens:20,messages:[]});expect(records[0].inputTokens).toBe(58);expect(records[0].metadata.usage).toMatchObject(usage);});});

describe("OpenAI usage details", () => {
  const details = {
    prompt_tokens: 100,
    completion_tokens: 40,
    total_tokens: 140,
    prompt_tokens_details: { cached_tokens: 64 },
    completion_tokens_details: { reasoning_tokens: 25 },
  };
  it("keeps cached and reasoning token details from a chat completion", async () => {
    const ai = wrapOpenAI(
      new OpenAI({ apiKey: "fake", fetch: async () => json({ ...completion, usage: details }) }),
      { client: telemetry },
    );
    await ai.chat.completions.create({ model: "test-model", messages: [] });
    expect(records[0]).toMatchObject({ inputTokens: 100, outputTokens: 40 });
    expect(records[0].metadata.usage).toMatchObject(details);
  });
  it("reads Responses API usage from a streamed response.completed event", async () => {
    const usage = {
      input_tokens: 90,
      output_tokens: 30,
      total_tokens: 120,
      input_tokens_details: { cached_tokens: 50 },
      output_tokens_details: { reasoning_tokens: 12 },
    };
    const response = { id: "resp_1", object: "response", model: "test-model", status: "completed", output: [], usage };
    const ai = wrapOpenAI(
      new OpenAI({
        apiKey: "fake",
        fetch: async () =>
          eventStream([
            { type: "response.created", sequence_number: 0, response: { ...response, status: "in_progress", usage: null } },
            { type: "response.completed", sequence_number: 1, response },
          ]),
      }),
      { client: telemetry },
    );
    for await (const event of await ai.responses.create({ model: "test-model", input: "hi", stream: true })) {
      expect(event).toBeDefined();
    }
    expect(records[0]).toMatchObject({ inputTokens: 90, outputTokens: 30 });
    expect(records[0].metadata.usage).toMatchObject(usage);
  });
});

describe("OpenAI stream and tool-loop helpers", () => {
  type Setup = "wrap" | "init" | "both";
  const setups: Setup[] = ["wrap", "init", "both"];
  const text = { ...completion, object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }] };
  const { usage: _usage, ...textWithoutUsage } = text;
  const call = { ...textWithoutUsage, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "search", arguments: "{}" } }] }, finish_reason: "tool_calls" }] };
  const usageOnly = { ...completion, object: "chat.completion.chunk", choices: [] };
  const response = {
    id: "r1", object: "response", created_at: 1, status: "completed", model: "test-model", usage: { input_tokens: 7, output_tokens: 2, total_tokens: 9 },
    output: [{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "ok", annotations: [] }] }],
  };
  const responseEvents = [
    { type: "response.created", sequence_number: 0, response: { ...response, status: "in_progress", output: [], usage: null } },
    { type: "response.output_item.added", sequence_number: 1, output_index: 0, item: { ...response.output[0], content: [] } },
    { type: "response.content_part.added", sequence_number: 2, output_index: 0, item_id: "m1", content_index: 0, part: { type: "output_text", text: "", annotations: [] } },
    { type: "response.output_text.delta", sequence_number: 3, output_index: 0, item_id: "m1", content_index: 0, delta: "ok", logprobs: [] },
    { type: "response.completed", sequence_number: 4, response },
  ];
  /** Answers like OpenAI: a tool call first when tools are given, and a usage chunk only when it is asked for. */
  const api = async (url: any, init: any) => {
    const body = JSON.parse(init.body);
    if (String(url).endsWith("/responses")) return body.stream ? eventStream(responseEvents) : json(response);
    const tool = body.tools && body.messages.at(-1).role !== "tool";
    if (body.stream) return eventStream([tool ? call : textWithoutUsage, ...(body.stream_options?.include_usage ? [usageOnly] : [])]);
    return json(tool ? { ...completion, choices: [{ index: 0, finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: call.choices[0].delta.tool_calls } }] } : completion);
  };
  const refuse = async () => new Response(JSON.stringify({ error: { message: "bad" } }), { status: 400, headers: { "content-type": "application/json" } });
  const plain = (fetch: any = api) => new OpenAI({ apiKey: "fake", maxRetries: 0, fetch });
  const traced = async (setup: Setup, fetch: any = api) => {
    if (setup !== "wrap") await init({ client: telemetry }).ready;
    return setup === "init" ? plain(fetch) : wrapOpenAI(plain(fetch), { client: telemetry });
  };
  const body = { model: "test-model", messages: [{ role: "user" as const, content: "hi" }] };
  const tools = [{ type: "function" as const, function: { name: "search", description: "", parameters: {}, parse: JSON.parse, function: async () => "found" } }];
  const llms = () => records.filter((r) => r.spanType === "llm_call");
  const settled = () => new Promise((resolve) => setTimeout(resolve, 20));
  /** Everything the caller can listen to, in order. */
  const watch = async (runner: any) => {
    const seen: string[] = [runner.constructor.name];
    for (const name of ["chunk", "event", "message", "chatCompletion", "content", "functionToolCallResult", "totalUsage", "end"])
      runner.on(name, (...args: any[]) => seen.push(`${name} ${JSON.stringify(args)}`));
    await runner.done();
    return seen;
  };
  afterEach(() => uninit());

  it.each(setups)("records a chat stream once with its tokens and leaves its events alone (%s)", async (setup) => {
    const expected = await watch(plain().chat.completions.stream(body));
    expect(await watch((await traced(setup)).chat.completions.stream(body))).toEqual(expected);
    expect(llms()).toHaveLength(1);
    expect(llms()[0]).toMatchObject({ modelId: "test-model", output: "ok", inputTokens: 12, outputTokens: 4 });
    expect(llms()[0].errorType).toBeUndefined();
  });
  /** Every way to read a streamed `create`, as the text the app ends up with. */
  const readers: Record<string, (ai: OpenAI, params: any) => Promise<unknown>> = {
    iterate: async (ai, params) => collect(await ai.chat.completions.create(params)),
    withResponse: async (ai, params) => collect((await ai.chat.completions.create(params).withResponse()).data),
    tee: async (ai, params) => Promise.all(((await ai.chat.completions.create(params)) as any).tee().map(collect)),
    toReadableStream: async (ai, params) => new Response(((await ai.chat.completions.create(params)) as any).toReadableStream()).text(),
    asResponse: async (ai, params) => messages(await (await ai.chat.completions.create(params).asResponse()).text()),
    rawBesideParsed: async (ai, params) => messages(await (await ai.chat.completions.create(params).withResponse()).response.text()),
    parsedAfterRaw: async (ai, params) => {
      const reply = ai.chat.completions.create(params);
      const [first, second] = [await reply.asResponse(), await reply.asResponse()];
      return [first === second, await collect(await reply)];
    },
  };
  /** The messages of a raw reply. */
  const messages = (text: string) => text.split("\n\n").filter(Boolean).map((part) => (part.includes("[DONE]") ? part : JSON.parse(part.slice(5))));
  const collect = async (stream: any) => { const seen = []; for await (const chunk of stream) seen.push(chunk); return seen; };
  /** Azure's first chunk has no choices either, and some providers send the usage on their last real chunk by themselves. */
  const azureFirst = { ...textWithoutUsage, choices: [], prompt_filter_results: [] };
  const fromProvider = async (_url: any, init: any) => {
    const asked = JSON.parse(init.body).stream_options?.include_usage;
    const nulls = asked ? { usage: null } : {};
    return eventStream([{ ...azureFirst, ...nulls }, { ...textWithoutUsage, ...nulls }, text, ...(asked ? [usageOnly] : [])]);
  };
  it.each(setups.flatMap((setup) => Object.keys(readers).map((reader) => [setup, reader] as const)))("gives the app the chunks it would get without Uncoil (%s, %s)", async (setup, reader) => {
    for (const own of [{}, { stream_options: { include_usage: true } }, { stream_options: { include_usage: false } }]) {
      const params = { ...body, stream: true, ...own };
      uninit();
      const expected = await readers[reader](plain(fromProvider), params);
      expect(await readers[reader](await traced(setup, fromProvider), params)).toEqual(expected);
    }
    // The parsed stream is what gets recorded, and here the app leaves it unread.
    if (reader === "rawBesideParsed") return;
    expect(llms()).toHaveLength(3);
    if (!["asResponse", "parsedAfterRaw"].includes(reader)) for (const record of llms()) expect(record).toMatchObject({ output: "okok", inputTokens: 12, outputTokens: 4 });
  });
  it("keeps a raw reply that a custom fetch returns as a Node stream a clean Node stream", async () => {
    const nodeFetch = async (url: any, init: any) => {
      const { headers, body } = await fromProvider(url, init);
      return { ok: true, status: 200, headers, body: Readable.fromWeb(body as any) };
    };
    const read = async (ai: OpenAI) => {
      const { body: raw } = await ai.chat.completions.create({ ...body, stream: true }).asResponse();
      expect(raw).toBeInstanceOf(Readable);
      return messages((await collect(raw)).map(String).join(""));
    };
    expect(await read(await traced("wrap", nodeFetch))).toEqual(await read(plain(nodeFetch)));
  });
  it.each(["\n", "\r\n", "\r"])("passes each piece of a raw reply on before the next one comes (line end %j)", async (eol) => {
    let send!: ReadableStreamDefaultController<Uint8Array>;
    const fetch = async () => new Response(new ReadableStream({ start: (c) => { send = c; } }), { headers: { "content-type": "text/event-stream" } });
    const ai = await traced("wrap", fetch);
    const raw = (await ai.chat.completions.create({ ...body, stream: true }).asResponse()).body!.getReader();
    const message = `data: ${JSON.stringify(textWithoutUsage)}${eol}${eol}`;
    const read = async () => new TextDecoder().decode((await raw.read()).value);
    const write = (piece: string) => send.enqueue(new TextEncoder().encode(piece));
    for (let i = 0; i < 2; i++) {
      const next = read();
      write(message);
      expect(await Promise.race([next, settled().then(() => "held back")])).toBe(message);
    }
    // A cut inside the empty line keeps the message whole.
    const next = read();
    write(message.slice(0, -1));
    write(eol.slice(-1));
    expect(await next).toBe(message);
  });
  it("stops the reply and records the error when the app throws into the iterator", async () => {
    const outcome = async (ai: OpenAI) => {
      const reply: any = await ai.chat.completions.create({ ...body, stream: true });
      const iterator = reply[Symbol.asyncIterator]();
      await iterator.next();
      const error = await iterator.throw(new Error("app stopped")).catch((e: Error) => e.message);
      return [error, reply.controller.signal.aborted, (await iterator.next()).done];
    };
    expect(await outcome(await traced("wrap", fromProvider))).toEqual(await outcome(plain(fromProvider)));
    expect(llms()).toHaveLength(1);
    expect(llms()[0].errorMessage).toBe("app stopped");
  });
  it("leaves the usage in an OpenRouter stream, which always has it", async () => {
    const bodies: any[] = [];
    const fetch = async (_url: any, init: any) => { bodies.push(JSON.parse(init.body)); return eventStream([textWithoutUsage, usageOnly]); };
    const ai = wrapOpenAI(new OpenAI({ apiKey: "fake", fetch, baseURL: "https://openrouter.ai/api/v1" }), { client: telemetry });
    expect(await collect(await ai.chat.completions.create({ ...body, stream: true }))).toEqual([textWithoutUsage, usageOnly]);
    expect(bodies[0]).not.toHaveProperty("stream_options");
    expect(llms()[0]).toMatchObject({ inputTokens: 12, outputTokens: 4 });
  });
  it("passes on the usage chunk the caller asked for", async () => {
    const final = await (await traced("wrap")).chat.completions.stream({ ...body, stream_options: { include_usage: true } }).finalChatCompletion();
    expect(final.usage?.total_tokens).toBe(16);
    expect(llms()[0]).toMatchObject({ inputTokens: 12, outputTokens: 4 });
  });
  const named = { error: { message: "Unrecognized request argument supplied: stream_options" } };
  const refusals = [[400, named], [422, { detail: [{ loc: ["body", "stream_options"], msg: "Extra inputs are not permitted" }] }]] as const;
  /** A provider that does not know `stream_options` and refuses any request that has it. `sent` lists which requests had it. */
  const withoutUsageOption = (sent: boolean[], status: number, reply: object) => async (url: any, init: any) => {
    sent.push("stream_options" in JSON.parse(init.body));
    return sent.at(-1) ? new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } }) : api(url, init);
  };
  it.each(setups.flatMap((setup) => refusals.map(([status, reply]) => [setup, status, reply] as const)))("answers when the provider refuses the usage option (%s, %s)", async (setup, status, reply) => {
    const uses: Record<string, (ai: OpenAI, params: any) => Promise<unknown>> = {
      stream: (ai, params) => watch(ai.chat.completions.stream(params)),
      runTools: (ai, params) => watch(ai.chat.completions.runTools({ ...params, tools, stream: true })),
      create: async (ai, params) => { const seen = []; for await (const chunk of await ai.chat.completions.create({ ...params, stream: true }) as any) seen.push(chunk); return seen; },
      withResponse: async (ai, params) => { const { data, response } = await ai.chat.completions.create({ ...params, stream: true }).withResponse(); const seen: unknown[] = [response.status]; for await (const chunk of data as any) seen.push(chunk); return seen; },
    };
    for (const [name, use] of Object.entries(uses)) {
      const params = { ...body, model: `refuses-${setup}-${status}-${name}` };
      uninit();
      const expected = await use(plain(), params);
      const sent: boolean[] = [];
      const ai = await traced(setup, withoutUsageOption(sent, status, reply));
      records.length = 0;
      expect(await use(ai, params)).toEqual(expected);
      const calls = name === "runTools" ? 2 : 1;
      // Only the first request has the option; later ones already leave it out.
      expect(sent).toEqual([true, ...Array(calls).fill(false)]);
      expect(llms()).toHaveLength(calls);
      for (const record of llms()) { expect(record.errorType).toBeUndefined(); expect(record.inputTokens).toBeUndefined(); }
      await use(ai, params);
      expect(sent.filter(Boolean)).toHaveLength(1);
    }
  });
  it("does not leave an unhandled rejection when the caller reads a refused call later", async () => {
    const unhandled: unknown[] = [];
    const note = (error: unknown) => unhandled.push(error);
    process.on("unhandledRejection", note);
    const ai = await traced("wrap", withoutUsageOption([], 400, named));
    const reply = ai.chat.completions.create({ ...body, model: "refuses-later", stream: true });
    await settled();
    process.off("unhandledRejection", note);
    let text = "";
    for await (const chunk of await reply) text += chunk.choices[0].delta.content;
    expect([text, unhandled]).toEqual(["ok", []]);
  });
  it.each([
    ["another reason", 400, { error: { message: "bad" } }, {}],
    ["another status", 500, named, {}],
    ["the caller's own usage option", 400, named, { stream_options: { include_usage: true } }],
    ["the caller's own other option", 400, named, { stream_options: { include_obfuscation: false } }],
  ])("sends a request refused for %s only once", async (_, status, reply, own) => {
    let sent = 0;
    const ai = await traced("wrap", async () => { sent++; return new Response(JSON.stringify(reply), { status, headers: { "content-type": "application/json" } }); });
    await expect(ai.chat.completions.create({ ...body, stream: true, ...own })).rejects.toMatchObject({ status });
    expect(sent).toBe(1);
    expect(llms()).toHaveLength(1);
    expect(llms()[0].errorType).toBeDefined();
  });
  it.each(setups)("records a Responses stream once (%s)", async (setup) => {
    const params = { model: "test-model", input: "hi" };
    const expected = await watch(plain().responses.stream(params));
    expect(await watch((await traced(setup)).responses.stream(params))).toEqual(expected);
    expect(llms()).toHaveLength(1);
    expect(llms()[0]).toMatchObject({ output: "ok", inputTokens: 7, outputTokens: 2 });
  });
  it.each(setups.flatMap((setup) => [[setup, false], [setup, true]] as const))("records every model call of runTools (%s, stream %s)", async (setup, stream) => {
    const params: any = { ...body, tools, stream };
    const expected = await watch(plain().chat.completions.runTools(params));
    expect(await watch((await traced(setup)).chat.completions.runTools(params))).toEqual(expected);
    expect(llms().map((r) => [r.inputTokens, r.outputTokens, r.metadata.finishReason])).toEqual([[12, 4, "tool_calls"], [12, 4, "stop"]]);
  });
  it.each(setups)("records structured-output parse() once (%s)", async (setup) => {
    const ai = await traced(setup);
    expect((await ai.chat.completions.parse(body)).choices[0].message.content).toBe("ok");
    expect((await ai.responses.parse({ model: "test-model", input: "hi" })).output_text).toBe("ok");
    expect(llms().map((r) => r.inputTokens)).toEqual([12, 7]);
  });
  it.each(setups)("records failed helper calls and gives the caller the same error (%s)", async (setup) => {
    const ai = await traced(setup, refuse);
    const params: any = { ...body, tools };
    await expect(ai.chat.completions.stream(body).done()).rejects.toMatchObject({ status: 400 });
    await expect(ai.responses.stream({ model: "test-model", input: "hi" }).done()).rejects.toMatchObject({ status: 400 });
    await expect(ai.chat.completions.runTools(params).done()).rejects.toMatchObject({ status: 400 });
    await expect(ai.chat.completions.parse(body)).rejects.toMatchObject({ status: 400 });
    expect(llms().map((r) => [r.errorMessage, r.metadata.cancelled])).toEqual(Array(4).fill(["400 bad", false]));
  });
  it.each(setups)("marks a helper stopped early as cancelled, once (%s)", async (setup) => {
    const ai = await traced(setup);
    for await (const _ of ai.chat.completions.stream(body)) break;
    for await (const _ of ai.responses.stream({ model: "test-model", input: "hi" })) break;
    const beforeSending = ai.chat.completions.stream(body);
    beforeSending.abort();
    await beforeSending.done().catch(() => {});
    await settled();
    expect(llms().map((r) => [r.errorType, r.metadata.cancelled])).toEqual(Array(3).fill(["AbortError", true]));
  });
  it("ends the step of a stream whose request was never sent", async () => {
    await expect((await traced("wrap")).chat.completions.stream({ model: "test-model" } as any).done()).rejects.toThrow();
    await settled();
    expect(llms()).toHaveLength(1);
    expect(llms()[0].errorMessage).toBe("The request was not sent");
  });
  it("keeps the calls in their run and stops them at the run's limit", async () => {
    const ai = await traced("wrap");
    const limited = (body: () => Promise<unknown>) => span("agent", body, { type: "agent", client: telemetry, root: true, guard: { maxSteps: 1 } });
    await expect(limited(() => ai.chat.completions.runTools({ ...body, tools } as any).done())).rejects.toThrow();
    expect(llms()).toHaveLength(1);
    expect(new Set(records.map((r) => r.runId)).size).toBe(1);
    let second: unknown;
    await limited(async () => {
      await ai.chat.completions.stream(body).done();
      try { ai.chat.completions.stream(body); } catch (error) { second = error; }
    }).catch(() => {});
    expect(second).toBeInstanceOf(GuardStopError);
    expect(llms()).toHaveLength(2);
  });
});
