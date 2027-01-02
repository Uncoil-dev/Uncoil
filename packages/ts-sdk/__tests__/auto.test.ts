import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AsyncLocalStorage } from "node:async_hooks";
import nodeModule, { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { initTargets } from "../src/integrations/auto";
import * as sdk from "../src/index";
import EsmOpenAI from "openai";
import { init, uninit, wrapOpenAI, currentGuard, GuardStopError, traceAgent, UncoilClient, UncoilTracingProcessor } from "../src/index";

// init() patches the package's CommonJS build (the one `require` gets), so load that build here.
const cjs = createRequire(import.meta.url);
const OpenAI = cjs("openai").OpenAI as typeof import("openai").default;
const Anthropic = cjs("@anthropic-ai/sdk").Anthropic as typeof import("@anthropic-ai/sdk").default;
const records: any[] = [];
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => { records.push({ ...data }); });
const json = (body: any) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const completion = {
  id: "chat-1", object: "chat.completion", created: 1, model: "test-model",
  choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
};
const message = {
  id: "msg-1", type: "message", role: "assistant", model: "test-model", content: [{ type: "text", text: "ok" }],
  stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 8, output_tokens: 3 },
};
const llms = () => records.filter((r) => r.spanType === "llm_call");

beforeEach(() => records.splice(0));
afterEach(() => uninit());

describe("init()", () => {
  it("traces OpenAI and Anthropic calls without wrapping the client", async () => {
    await init({ client: telemetry }).ready;
    const response = await new OpenAI({ apiKey: "fake", fetch: async () => json(completion) }).chat.completions.create({ model: "test-model", messages: [] });
    expect(response.choices[0].message.content).toBe("ok");
    await new Anthropic({ apiKey: "fake", fetch: async () => json(message) }).messages.create({ model: "test-model", max_tokens: 5, messages: [] });
    expect(llms()).toHaveLength(2);
    expect(llms()[0]).toMatchObject({ inputTokens: 12, outputTokens: 4 });
    expect(llms()[1]).toMatchObject({ inputTokens: 8, outputTokens: 3 });
  });
  it("traces the ES-module build on the very first call, without awaiting ready", async () => {
    init({ client: telemetry });
    await new EsmOpenAI({ apiKey: "fake", fetch: async () => json(completion) }).chat.completions.create({ model: "test-model", messages: [] });
    expect(llms()).toHaveLength(1);
    expect(llms()[0]).toMatchObject({ inputTokens: 12, outputTokens: 4 });
  });
  it("traces the very first ES-module call when a loader such as tsx converts what is required", async () => {
    const { _extensions: handlers, _cache: loaded } = nodeModule as any;
    const path = cjs.resolve("openai/resources/chat/completions").replace(/\.js$/, ".mjs");
    const { [path]: before } = loaded;
    delete loaded[path];
    handlers[".mjs"] = (module: any) => { module.exports = { Completions: class { create() {} } }; };
    try {
      init({ client: telemetry });
      await new EsmOpenAI({ apiKey: "fake", fetch: async () => json(completion) }).chat.completions.create({ model: "test-model", messages: [] });
      expect(llms()).toHaveLength(1);
    } finally {
      delete handlers[".mjs"];
      delete loaded[path];
      if (before) loaded[path] = before;
    }
  });
  it("does not record a call twice when the client is also wrapped", async () => {
    await init({ client: telemetry }).ready;
    const ai = wrapOpenAI(new OpenAI({ apiKey: "fake", fetch: async () => json(completion) }), { client: telemetry });
    await ai.chat.completions.create({ model: "test-model", messages: [] });
    expect(llms()).toHaveLength(1);
  });
  it("leaves a model call of the OpenAI Agents SDK to the processor, and still records the app's own call in a tool", async () => {
    // As in @openai/agents-core: the processor hears of a span only after the call inside it has started.
    const key = Symbol.for("openai.agents.core.asyncLocalStorage");
    const storage = new AsyncLocalStorage<unknown>();
    vi.stubGlobal(key as unknown as string, storage);
    await init({ client: telemetry }).ready;
    const ai = new OpenAI({ apiKey: "fake", fetch: async () => json(completion) });
    const callInside = (type: string) => storage.run({ active: true, span: { spanId: "s1", traceId: "trace_1", spanData: { type } } }, () => ai.chat.completions.create({ model: "test-model", messages: [] }));
    await callInside("generation");
    expect(llms()).toHaveLength(1); // no processor of ours is on, so init() is the one that records it
    const processor = new UncoilTracingProcessor({ client: telemetry });
    await processor.onTraceStart({ traceId: "trace_1", name: "support" });
    await callInside("generation");
    expect(llms()).toHaveLength(1);
    // With traceIncludeSensitiveData off the span has no usage, so it comes from the call.
    const span = { spanId: "s1", traceId: "trace_1", parentId: null, spanData: { type: "generation" } };
    await processor.onSpanStart(span);
    await processor.onSpanEnd(span);
    expect(llms().slice(1)).toMatchObject([{ inputTokens: 12, outputTokens: 4, modelId: "test-model" }]);
    await callInside("function");
    expect(llms()).toHaveLength(3);
    // The processor cannot stop a run, so the call has to.
    const calls = vi.fn();
    const looping = traceAgent(async () => {
      currentGuard()!.kill();
      await callInside("generation");
      calls();
    }, { client: telemetry, guard: { maxSteps: 5 } });
    await expect(looping()).rejects.toThrow(GuardStopError);
    expect(calls).not.toHaveBeenCalled();
    await processor.onTraceEnd({ traceId: "trace_1", name: "support" });
    await callInside("generation");
    expect(llms()).toHaveLength(4);
    vi.unstubAllGlobals();
  });
  describe("a model call of the OpenAI Agents SDK that the processor records", () => {
    const trace = { traceId: "trace_2", name: "support" };
    const messages = [{ role: "user" as const, content: "the question" }];
    const storage = new AsyncLocalStorage<unknown>();
    const reject = async () => new Response(JSON.stringify({ error: { message: "too long: the question" } }), { status: 400, headers: { "content-type": "application/json" } });
    let processor: UncoilTracingProcessor;
    beforeEach(() => vi.stubGlobal(Symbol.for("openai.agents.core.asyncLocalStorage") as unknown as string, storage));
    afterEach(async () => {
      await processor.onTraceEnd(trace);
      vi.unstubAllGlobals();
    });
    /** One model call as the Agents SDK makes it, with the options given to init() and none to the processor. */
    async function modelCall(fetch: () => Promise<Response>, options: sdk.IntegrationOptions = {}, spanError?: { message: string }, processorClient = telemetry, baseURL?: string) {
      await init({ client: telemetry, ...options }).ready;
      processor = new UncoilTracingProcessor({ client: processorClient });
      await processor.onTraceStart(trace);
      const span: any = { spanId: "s1", traceId: trace.traceId, parentId: null, spanData: { type: "generation" } };
      const ai = new OpenAI({ apiKey: "fake", maxRetries: 0, fetch, baseURL });
      const call = storage.run({ active: true, span }, () => ai.chat.completions.create({ model: "test-model", messages }));
      await processor.onSpanStart(span);
      await call.catch(() => {});
      await processor.onSpanEnd({ ...span, error: spanError });
    }
    it("has the cost by the function given to init()", async () => {
      await modelCall(async () => json(completion), { calculateCost: () => 0.4 });
      expect(llms()).toMatchObject([{ inputTokens: 12, outputTokens: 4, costUsd: 0.4, metadata: { costKnown: true } }]);
    });
    it("gives that function the host's name, such as groq, for an OpenAI client with another address", async () => {
      const calculateCost = vi.fn(() => 0.4);
      await modelCall(async () => json(completion), { calculateCost }, undefined, telemetry, "https://api.groq.com/openai/v1");
      expect(calculateCost).toHaveBeenCalledWith(expect.objectContaining({ provider: "groq" }));
    });
    it("counts that cost toward the run's cost cap", async () => {
      const fetch = vi.fn(async () => json(completion));
      const looping = traceAgent(async () => {
        for (let turn = 0; turn < 5; turn++) await modelCall(fetch, { calculateCost: () => 0.4 });
      }, { client: telemetry, guard: { maxCostUsd: 1 } });
      await looping().catch(() => {});
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    it.each<[string, sdk.GuardPolicy, number]>([
      ["a repeat of the same prompt", { loop: { maxRepeats: 3 } }, 3],
      ["an estimate that reads the prompt", { maxCostUsd: 0.5, estimateCostUsd: (step) => (JSON.stringify(step.input ?? "").includes("the question") ? 0.6 : 0) }, 0],
      ["an estimate that reads the model", { maxCostUsd: 0.5, estimateCostUsd: (step) => (step.name === "openai.test-model" ? 0.6 : 0) }, 0],
      ["the step limit", { maxSteps: 2 }, 2],
      ["the token limit", { maxTokens: 20 }, 2],
    ])("is stopped before it is made by %s", async (_name, guard, allowed) => {
      const fetch = vi.fn(async () => json(completion));
      const looping = traceAgent(async () => {
        for (let turn = 0; turn < 6; turn++) await modelCall(fetch);
      }, { client: telemetry, guard });
      await looping().catch(() => {});
      expect(fetch).toHaveBeenCalledTimes(allowed);
    });
    it("has the provider's error, and its text only when the Agents SDK shows it", async () => {
      await modelCall(reject, {}, { message: "Error requesting response: 400 too long: the question" });
      await modelCall(reject, {}, { message: "Error requesting response" });
      const [shown, hidden] = llms();
      expect(shown).toMatchObject({ errorMessage: expect.stringContaining("too long"), metadata: { errorCode: "400" } });
      expect(hidden).toMatchObject({ errorMessage: "Error requesting response", metadata: { errorCode: "400" } });
      expect(JSON.stringify(hidden)).not.toContain("the question");
    });
    it("leaves the later calls of the same span to init(), so that each one counts", async () => {
      await init({ client: telemetry, calculateCost: () => 0.4 }).ready;
      processor = new UncoilTracingProcessor({ client: telemetry });
      const second = new UncoilTracingProcessor({ client: telemetry });
      await Promise.all([processor, second].map((each) => each.onTraceStart(trace)));
      const span: any = { spanId: "s1", traceId: trace.traceId, parentId: null, spanData: { type: "generation" } };
      const ai = new OpenAI({ apiKey: "fake", fetch: async () => json(completion) });
      await storage.run({ active: true, span }, async () => {
        for (let turn = 0; turn < 3; turn++) await ai.chat.completions.create({ model: "test-model", messages });
      });
      expect(llms()).toHaveLength(2);
      for (const each of [processor, second]) {
        await each.onSpanStart(span);
        await each.onSpanEnd(span);
      }
      expect(llms().map((step) => step.costUsd)).toEqual([0.4, 0.4, 0.4, 0.4]); // both processors have the first call
      await second.onTraceEnd(trace);
    });
    it("keeps the first outcome of a stream that fails, is cut off or is cancelled", async () => {
      const chunk = (choice: object) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "test-model", choices: [{ index: 0, delta: { content: "partial" }, finish_reason: null, ...choice }] })}\n\n`;
      const body = chunk({}) + chunk({ delta: {}, finish_reason: "length" }) + "data: [DONE]\n\n";
      const run = async (read: (stream: any) => Promise<void>, options: sdk.IntegrationOptions = {}) => {
        await init({ client: telemetry, ...options }).ready;
        processor = new UncoilTracingProcessor({ client: telemetry });
        await processor.onTraceStart(trace);
        const span: any = { spanId: "s1", traceId: trace.traceId, parentId: null, spanData: { type: "generation", input: messages } };
        await processor.onSpanStart(span);
        const ai = new OpenAI({ apiKey: "fake", fetch: async () => new Response(body, { headers: { "content-type": "text/event-stream" } }) });
        await read(await storage.run({ active: true, span }, () => ai.chat.completions.create({ model: "test-model", messages, stream: true })));
        await processor.onSpanEnd(span);
      };
      await run(async (stream) => { for await (const _ of stream); });
      await run(async (stream) => { for await (const _ of stream) break; });
      await run(async (stream) => { for await (const _ of stream) break; }, { captureOutput: false });
      const [cutOff, cancelled, notCaptured] = llms();
      expect(JSON.stringify(notCaptured)).not.toContain("partial");
      expect(cutOff).toMatchObject({ output: "partial", tags: ["truncated"], metadata: { finishReason: "length" } });
      expect(cancelled).toMatchObject({ output: "partial", errorType: "AbortError", metadata: { cancelled: true } });
    });
    it("is recorded by init() when the processor records for another client", async () => {
      const other = new UncoilClient({ apiKey: "other-key" });
      other.ingest = vi.fn(async () => {});
      await modelCall(async () => json(completion), {}, undefined, other);
      expect(llms()).toMatchObject([{ inputTokens: 12, outputTokens: 4 }]);
    });
  });
  it("records provider errors and rethrows them", async () => {
    await init({ client: telemetry }).ready;
    const ai = new OpenAI({ apiKey: "fake", maxRetries: 0, fetch: async () => new Response(JSON.stringify({ error: { message: "bad" } }), { status: 400, headers: { "content-type": "application/json" } }) });
    await expect(ai.chat.completions.create({ model: "test-model", messages: [] })).rejects.toThrow();
    expect(llms()[0].errorMessage).toBeTruthy();
  });
  it("lets a tool that starts after it replace the helpers of an Anthropic call", async () => {
    await init({ client: telemetry }).ready;
    const { Messages } = cjs("@anthropic-ai/sdk/resources/messages");
    const recorded = Messages.prototype.create;
    const seen: string[] = [];
    // As Datadog does on every call.
    Messages.prototype.create = function (...args: any[]) {
      const call = recorded.apply(this, args);
      for (const name of ["parse", "asResponse"]) {
        const original = call[name];
        Object.defineProperty(call, name, { configurable: true, writable: true, value(...rest: any[]) { seen.push(name); return original.apply(this, rest); } });
      }
      return call;
    };
    try {
      const events = [
        { type: "message_start", message: { ...message, content: [], stop_reason: null } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } },
        { type: "message_stop" },
      ];
      const claude = new Anthropic({ apiKey: "fake", fetch: async (_url: any, request: any) => JSON.parse(request.body).stream
        ? new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } })
        : json(message) });
      const ask = { model: "test-model", max_tokens: 5, messages: [{ role: "user" as const, content: "hi" }] };
      expect((await claude.messages.stream(ask).finalMessage()).content).toMatchObject([{ text: "ok" }]);
      const { data, response } = await claude.messages.create(ask).withResponse();
      expect([data.id, response.status]).toEqual(["msg-1", 200]);
      expect(llms()).toMatchObject([{ output: "ok", outputTokens: 3 }, { output: [{ text: "ok" }], outputTokens: 3 }]);
      expect(seen).toContain("parse");
      seen.length = 0;
      expect(await (await claude.messages.create(ask).asResponse()).json()).toMatchObject({ id: "msg-1" });
      expect(seen).toEqual(["asResponse"]);
    } finally {
      Messages.prototype.create = recorded;
    }
  });

  it("stops tracing after uninit()", async () => {
    init({ client: telemetry });
    uninit();
    await new OpenAI({ apiKey: "fake", fetch: async () => json(completion) }).chat.completions.create({ model: "test-model", messages: [] });
    expect(records).toHaveLength(0);
  });
  it("warns when a bundler put it inside the app, where it cannot reach the app's model library", async () => {
    const outDir = mkdtempSync(join(tmpdir(), "uncoil-bundle-"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await build({ configFile: false, logLevel: "silent", build: { ssr: fileURLToPath(new URL("../src/integrations/auto.ts", import.meta.url)), outDir, rollupOptions: { output: { format: "cjs", entryFileNames: "app.cjs" } } } });
      const app = cjs(join(outDir, "app.cjs"));
      await app.init({ client: telemetry }).ready;
      app.uninit();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"]');
    } finally { warn.mockRestore(); rmSync(outDir, { recursive: true, force: true }); }
  });
  it("warns once when no supported library is installed, and not when one is found", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await initTargets([{ provider: "openai", endpoint: "chat.completions.create", module: "uncoil-missing-lib", exportName: "Completions" }]).ready;
      expect(warn).toHaveBeenCalledTimes(1);
      const hint = String(warn.mock.calls[0][0]);
      expect(hint).toContain("openai");
      expect(hint).toContain("https://uncoil.dev/docs/typescript");
      // Every function the hint tells people to call must be a real export.
      const named = hint.match(/\b[a-z]+[A-Z][A-Za-z]*\b/g) ?? [];
      expect(named.length).toBeGreaterThan(0);
      for (const name of [...named, "span"]) expect(sdk, `${name} is not exported`).toHaveProperty(name);
      warn.mockClear();
      await init({ client: telemetry }).ready;
      expect(warn).not.toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });
});
