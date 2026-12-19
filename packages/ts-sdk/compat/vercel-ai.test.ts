import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { generateText, streamText, stepCountIs, tool, wrapLanguageModel, Output } from "ai";
import { z } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { span, traceAgent, traceTools, uncoilMiddleware } from "../src/index";
import { MockIngest, MockProvider, byType } from "./helpers";

const provider = new MockProvider();
const ingest = new MockIngest();
beforeAll(async () => {
  await provider.start();
  await ingest.start();
  // The returned function is the suite teardown.
  return async () => { await provider.stop(); await ingest.stop(); };
});
beforeEach(() => { ingest.reset(); });

const openaiModel = (config = {}) => wrapLanguageModel({
  model: createOpenAI({ apiKey: "sk-lab", baseURL: `${provider.url}/v1` }).chat("gpt-4o-mini"),
  middleware: uncoilMiddleware({ client: ingest.client(config) }),
});
const anthropicModel = () => wrapLanguageModel({
  model: createAnthropic({ apiKey: "sk-lab", baseURL: `${provider.url}/v1` })("claude-sonnet-5-5"),
  middleware: uncoilMiddleware({ client: ingest.client() }),
});

const weather = tool({ description: "weather", inputSchema: z.object({ city: z.string() }), execute: async ({ city }) => ({ city, temp: 4 }) });

describe("Vercel AI SDK with OpenAI provider", () => {
  it("records generateText usage, text and model", async () => {
    provider.reset({ kind: "text", text: "Oslo is cold", input: 19, output: 4 });
    const result = await generateText({ model: openaiModel(), prompt: "weather?" });
    expect(result.text).toBe("Oslo is cold");
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(ingest.rejected).toEqual([]);
    expect(llm).toMatchObject({ modelId: "gpt-4o-mini", inputTokens: 19, outputTokens: 4, output: "Oslo is cold" });
  });

  it("records one step per model call in a tool loop, with tool names and totals", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "weather", args: { city: "Oslo" } }], input: 30, output: 8 },
      { kind: "text", text: "It is 4 degrees", input: 50, output: 6 },
    );
    const result = await generateText({ model: openaiModel(), prompt: "weather?", tools: { weather }, stopWhen: stepCountIs(4) });
    expect(result.text).toBe("It is 4 degrees");
    const llm = byType(await ingest.collected(), "llm_call").sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    expect(llm).toHaveLength(2);
    expect(llm[0].metadata.toolCalls).toEqual(["weather"]);
    expect(llm[0].metadata.finishReason).toBe("tool-calls");
    expect(llm[1].metadata.finishReason).toBe("stop");
    expect(llm.map((s) => s.inputTokens)).toEqual([30, 50]);
  });

  it("records the executed tool as its own step when tools are wrapped with traceTools", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "weather", args: { city: "Oslo" } }], input: 30, output: 8 },
      { kind: "text", text: "done", input: 50, output: 6 },
    );
    const agent = traceAgent(async () => generateText({ model: openaiModel(), prompt: "weather?", tools: traceTools({ weather }, { client: ingest.client() }) as any, stopWhen: stepCountIs(4) }), { ...ingest.config(), name: "ai-sdk-agent" });
    await agent();
    const spans = await ingest.collected();
    const toolSpans = byType(spans, "tool_call");
    expect(toolSpans.map((s) => s.toolName)).toContain("weather");
    const root = spans.find((s) => !s.parentSpanId)!;
    expect(new Set(spans.map((s) => s.runId)).size).toBe(1);
    const ids = new Set(spans.map((s) => s.spanId));
    expect(spans.every((s) => !s.parentSpanId || ids.has(s.parentSpanId))).toBe(true);
    expect(root).toBeDefined();
  });

  it("runs parallel tool calls and records both tool steps under one run", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "weather", args: { city: "Oslo" } }, { name: "weather", args: { city: "Bergen" } }], input: 30, output: 8 },
      { kind: "text", text: "both", input: 50, output: 6 },
    );
    const agent = traceAgent(async () => generateText({ model: openaiModel(), prompt: "x", tools: traceTools({ weather }, { client: ingest.client() }) as any, stopWhen: stepCountIs(4) }), { ...ingest.config(), name: "parallel" });
    await agent();
    const spans = await ingest.collected();
    const tools = byType(spans, "tool_call").filter((s) => s.toolName === "weather");
    expect(tools).toHaveLength(2);
    expect(new Set(tools.map((s) => s.parentSpanId)).size).toBe(1);
  });

  it("records streamText text, usage and first-token time", async () => {
    provider.reset({ kind: "text", text: "a streamed answer from the model", input: 14, output: 8 });
    const result = streamText({ model: openaiModel(), prompt: "hi" });
    let text = "";
    for await (const part of result.textStream) text += part;
    expect(text).toBe("a streamed answer from the model");
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ inputTokens: 14, outputTokens: 8, output: text });
    expect(llm.ttftMs).toBeTypeOf("number");
  });

  it("records a streamed tool loop as two model steps", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "weather", args: { city: "Oslo" } }], input: 30, output: 8 },
      { kind: "text", text: "Four degrees", input: 50, output: 6 },
    );
    const result = streamText({ model: openaiModel(), prompt: "x", tools: { weather }, stopWhen: stepCountIs(4) });
    for await (const _ of result.fullStream);
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(2);
  });

  it("tags a reply cut off at the token limit as truncated", async () => {
    provider.reset({ kind: "text", text: "cut", input: 5, output: 1 });
    // The mock reports finish_reason "stop" unless told otherwise.
    provider.finishOverride = "length";
    await generateText({ model: openaiModel(), prompt: "x" });
    provider.finishOverride = undefined;
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm.metadata.finishReason).toBe("length");
    expect(llm.tags).toContain("truncated");
  });

  it("records structured output requests", async () => {
    provider.reset({ kind: "text", text: JSON.stringify({ city: "Oslo", temp: 4 }), input: 22, output: 9 });
    const result = await generateText({ model: openaiModel(), prompt: "weather", output: Output.object({ schema: z.object({ city: z.string(), temp: z.number() }) }) });
    expect((result as any).output).toEqual({ city: "Oslo", temp: 4 });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ inputTokens: 22, outputTokens: 9 });
  });

  it("records a provider error as a failed step and the call still throws", async () => {
    provider.reset({ kind: "error", status: 500, message: "upstream down" });
    await expect(generateText({ model: openaiModel(), prompt: "x", maxRetries: 0 })).rejects.toThrow();
    const failed = byType(await ingest.collected(), "llm_call").filter((s) => s.errorType);
    expect(failed).toHaveLength(1);
    expect(failed[0].errorMessage).toContain("upstream down");
  });

  it("does not record the request's authorization header", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await generateText({ model: openaiModel(), prompt: "x", headers: { authorization: "Bearer secret-token-abcdefghijkl", "x-api-key": "key-abcdefghijklmnop" } });
    const spans = await ingest.collected();
    expect(JSON.stringify(spans)).not.toContain("secret-token-abcdefghijkl");
    expect(JSON.stringify(spans)).not.toContain("key-abcdefghijklmnop");
  });

  it("aborting a stream is recorded as cancelled", async () => {
    provider.reset({ kind: "text", text: "a long answer we never finish reading ".repeat(5), input: 5, output: 50 });
    const controller = new AbortController();
    const result = streamText({ model: openaiModel(), prompt: "x", abortSignal: controller.signal, onError: () => {} });
    for await (const _ of result.textStream) { controller.abort(); break; }
    await new Promise((r) => setTimeout(r, 50));
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0].errorType).toBeTruthy();
  });

  it("keeps a span around generateText as the parent of the model step", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await traceAgent(async () => span("planner", async () => generateText({ model: openaiModel(), prompt: "x" })), { ...ingest.config(), name: "outer" })();
    const spans = await ingest.collected();
    const planner = spans.find((s) => s.toolName === "planner")!;
    const llm = byType(spans, "llm_call")[0];
    expect(llm.parentSpanId).toBe(planner.spanId);
  });
});

describe("Vercel AI SDK with Anthropic provider", () => {
  it("records generateText with cache-inclusive input tokens", async () => {
    provider.reset({ kind: "text", text: "Hej", input: 10, output: 2, cacheRead: 40 });
    await generateText({ model: anthropicModel(), prompt: "hi" });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ modelId: "claude-sonnet-5-5", outputTokens: 2 });
    expect(llm.inputTokens).toBe(50);
  });

  it("records a streamed Anthropic tool loop", async () => {
    provider.reset(
      { kind: "tools", calls: [{ name: "weather", args: { city: "Oslo" } }], input: 30, output: 8 },
      { kind: "text", text: "Four", input: 50, output: 6 },
    );
    const result = streamText({ model: anthropicModel(), prompt: "x", tools: { weather }, stopWhen: stepCountIs(4) });
    for await (const _ of result.fullStream);
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(2);
    expect(llm.some((s) => s.metadata.toolCalls?.includes("weather"))).toBe(true);
  });
});
