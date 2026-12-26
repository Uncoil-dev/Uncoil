import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { GuardStopError, init, uninit, traceAgent, UncoilClient, UncoilTracingProcessor, wrapAnthropic, wrapOpenAI } from "../src/index";

// An update must not start sending text that 0.8.1 did not send. Every case here is something 0.8.1 left out.
const apiKey = "uncoil_sk_live_eu_abcdefghijklmnop";
const SECRET = "zebra-secret-text";
let sent: any[] = [];

beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: { body: string }) => {
    sent.push(JSON.parse(options.body));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => { uninit(); vi.unstubAllGlobals(); delete process.env.UNCOIL_CAPTURE_ALL_TEXT; });

const make = (config = {}) => new UncoilClient({ apiKey, ...config });
const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const events = (list: any[]) => new Response(list.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });

const chat = { id: "c", object: "chat.completion", created: 1, model: "m", usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 }, choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: SECRET } }] };
const response = { id: "r", object: "response", model: "m", status: "completed", usage: { input_tokens: 12, output_tokens: 4, total_tokens: 16 }, output: [{ id: "o", type: "message", role: "assistant", content: [{ type: "output_text", text: SECRET, annotations: [] }] }] };
const claude = { id: "msg", type: "message", role: "assistant", model: "m", stop_reason: "end_turn", content: [{ type: "text", text: SECRET }], usage: { input_tokens: 12, output_tokens: 4 } };
const claudeEvents = [
  { type: "message_start", message: { ...claude, content: [], stop_reason: null } },
  { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
  { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: SECRET } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 4 } },
  { type: "message_stop" },
];
const openai = (body: unknown) => new OpenAI({ apiKey: "fake", fetch: async () => reply(body) });
const anthropic = (answer: () => Response) => new Anthropic({ apiKey: "fake", fetch: async () => answer() });
const messages: any = [{ role: "user", content: SECRET }];
const ask: any = { model: "m", max_tokens: 5, messages };

const calls: Record<string, (client: UncoilClient) => Promise<unknown>> = {
  "runTools of a wrapped client": (client) => wrapOpenAI(openai(chat), { client }).chat.completions.runTools({ model: "m", messages, tools: [] }).done(),
  "a wrapped client copied with withOptions": (client) => wrapOpenAI(openai(chat), { client }).withOptions({ maxRetries: 0 }).chat.completions.create({ model: "m", messages }),
  "parse() seen by init()": async (client) => { await init({ client }).ready; await openai(response).responses.parse({ model: "m", input: SECRET }); },
  "the Anthropic tool runner": (client) => wrapAnthropic(anthropic(() => reply(claude)), { client }).beta.messages.toolRunner({ ...ask, tools: [] }).runUntilDone(),
  "the streamed Anthropic tool runner": async (client) => {
    for await (const turn of wrapAnthropic(anthropic(() => events(claudeEvents)), { client }).beta.messages.toolRunner({ ...ask, tools: [], stream: true })) for await (const _ of turn as any);
  },
};

describe("captureAllText", () => {
  it.each(Object.entries(calls))("records %s without its text until it is turned on", async (_name, call) => {
    const client = make();
    await call(client);
    await client.flush();
    const step = sent.find((s) => s.spanType === "llm_call");
    expect(step).toMatchObject({ modelId: "m", inputTokens: 12, outputTokens: 4, metadata: { contentRecorded: false } });
    expect(JSON.stringify(sent)).not.toContain(SECRET);

    sent = [];
    uninit();
    const all = make({ captureAllText: true });
    await call(all);
    await all.flush();
    const full = sent.find((s) => s.spanType === "llm_call");
    expect(JSON.stringify(full.input)).toContain(SECRET);
    expect(JSON.stringify(full.output)).toContain(SECRET);
  });

  it("still records the text of the calls that 0.8.1 recorded", async () => {
    const client = make();
    await wrapOpenAI(openai(chat), { client }).chat.completions.create({ model: "m", messages });
    await wrapOpenAI(openai(response), { client }).responses.parse({ model: "m", input: SECRET });
    await traceAgent(async () => SECRET, { apiKey })();
    await client.flush();
    for (const step of sent) expect(JSON.stringify(step.output)).toContain(SECRET);
  });

  const agents: Record<string, [(...args: any[]) => any, string]> = {
    "a generator": [async function* () { yield SECRET; yield SECRET; }, "[stream, 2 parts]"],
    "a streamed Response": [async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(SECRET)); c.close(); } }), { headers: { "content-type": "text/plain" } }), "[text/plain, 17 bytes]"],
  };
  it.each(Object.entries(agents))("sends neither the arguments of an agent nor what it streams: %s", async (_name, [agent, note]) => {
    const read = async () => {
      const answer = await traceAgent(agent, { apiKey, name: "bot" })(SECRET);
      if (answer instanceof Response) await answer.text(); else for await (const _ of answer);
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      return sent.pop();
    };
    const root = await read();
    expect(root).toMatchObject({ spanType: "run_end", output: note });
    expect(JSON.stringify(root)).not.toContain(SECRET);
    process.env.UNCOIL_CAPTURE_ALL_TEXT = "true";
    const full = await read();
    expect(full.input).toContain(SECRET);
    expect(full.output).toContain(SECRET);
  });

  it("names the error of an agent that breaks while it streams, without its text", async () => {
    const broken = traceAgent(async function* () { yield 1; throw new RangeError(SECRET); }, { apiKey, name: "bot" });
    await expect((async () => { for await (const _ of broken()); })()).rejects.toThrow(SECRET);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ spanType: "error", errorType: "RangeError", errorMessage: "RangeError" });
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });

  it("sends no prompt, error cause, session or user of the OpenAI Agents SDK that 0.8.1 left out", async () => {
    const run = async (client: UncoilClient) => {
      const processor = new UncoilTracingProcessor({ client });
      const trace = { traceId: "t", name: "support", groupId: SECRET, metadata: { user_id: SECRET } };
      await processor.onTraceStart(trace);
      const span: any = { spanId: "s", traceId: "t", parentId: null, spanData: { type: "response" }, error: null };
      await processor.onSpanStart(span);
      span.spanData = { type: "response", _input: SECRET, _response: { model: "m", output: "ok", usage: { input_tokens: 12, output_tokens: 4 } } };
      span.error = { message: "Error getting response", data: { error: SECRET } };
      await processor.onSpanEnd(span);
      await processor.onTraceEnd(trace);
      await client.flush();
    };
    await run(make());
    expect(sent.find((s) => s.spanId === "s")).toMatchObject({ inputTokens: 12, errorMessage: "Error getting response" });
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    sent = [];
    await run(make({ captureAllText: true }));
    expect(sent.find((s) => s.spanId === "s")).toMatchObject({ input: SECRET, sessionId: SECRET, endUserId: SECRET, errorMessage: `Error getting response: ${SECRET}` });
  });

  it("keeps the text of calls that init() already recorded, also when the client is wrapped too", async () => {
    const client = make();
    await init({ client }).ready;
    await anthropic(() => reply(claude)).beta.messages.toolRunner({ ...ask, tools: [] }).runUntilDone();
    await calls["a wrapped client copied with withOptions"](client);
    await client.flush();
    const steps = sent.filter((s) => s.spanType === "llm_call");
    expect(steps).toHaveLength(2);
    for (const step of steps) expect(JSON.stringify(step.input) + JSON.stringify(step.output)).toMatch(new RegExp(`${SECRET}.*${SECRET}`));
  });

  it("names the error of a held call in the guard's receipt without its text", async () => {
    const client = make();
    const refusing = wrapOpenAI(new OpenAI({ apiKey: "fake", maxRetries: 0, fetch: async () => new Response(JSON.stringify({ error: { message: SECRET } }), { status: 400 }) }), { client }).withOptions({ timeout: 5000 });
    const run = traceAgent(async () => {
      for (let i = 0; i < 5; i++) await refusing.chat.completions.create({ model: "m", messages }).catch((error) => { if (error instanceof GuardStopError) throw error; });
    }, { apiKey, guard: {} });
    await expect(run()).rejects.toBeInstanceOf(GuardStopError);
    await client.flush();
    await vi.waitFor(() => expect(sent.find((s) => s.toolName === "guard_stop")).toBeDefined());
    expect(JSON.stringify(sent.find((s) => s.toolName === "guard_stop").output)).toContain("Error");
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });

  it.each(["tee", "toReadableStream"])("holds back the text of a stream read with %s()", async (way) => {
    for (const captureAllText of [false, true]) {
      sent = [];
      const client = make({ captureAllText });
      const stream: any = await wrapAnthropic(anthropic(() => events(claudeEvents)), { client }).messages.create({ ...ask, stream: true });
      if (way === "tee") for (const half of stream.tee()) for await (const _ of half);
      else expect(await new Response(stream.toReadableStream()).text()).toContain(SECRET);
      await client.flush();
      expect(sent.find((s) => s.spanType === "llm_call")).toMatchObject({ inputTokens: 12, outputTokens: 4 });
      expect(JSON.stringify(sent).includes(SECRET)).toBe(captureAllText);
    }
  });

  it("names the tools of a streamed Responses reply without their arguments", async () => {
    const output = [{ type: "function_call", id: "f", call_id: "c1", name: "lookup", arguments: SECRET, status: "completed" }];
    const stream = () => events([{ type: "response.completed", sequence_number: 0, response: { ...response, output } }]);
    for (const captureAllText of [false, true]) {
      sent = [];
      const client = make({ captureAllText });
      const ai = wrapOpenAI(new OpenAI({ apiKey: "fake", fetch: async () => stream() }), { client });
      for await (const _ of await ai.responses.create({ model: "m", input: "hi", stream: true }));
      await client.flush();
      expect(sent.find((s) => s.spanType === "llm_call").metadata.toolCalls).toMatchObject([{ id: "c1", name: "lookup" }]);
      expect(JSON.stringify(sent).includes(SECRET)).toBe(captureAllText);
    }
  });
});
