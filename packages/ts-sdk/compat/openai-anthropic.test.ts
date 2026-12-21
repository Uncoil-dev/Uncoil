import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { span, traceAgent, wrapAnthropic, wrapOpenAI } from "../src/index";
import { MockIngest, MockProvider, byType, isOneTree } from "./helpers";

const provider = new MockProvider();
const ingest = new MockIngest();
beforeAll(async () => {
  await provider.start();
  await ingest.start();
  // The returned function is the suite teardown.
  return async () => { await provider.stop(); await ingest.stop(); };
});
beforeEach(() => { ingest.reset(); });

const openai = (client = ingest.client(), options = {}) =>
  wrapOpenAI(new OpenAI({ apiKey: "sk-lab", baseURL: `${provider.url}/v1`, maxRetries: 0 }), { client, ...options });
const anthropic = (client = ingest.client(), options = {}) =>
  wrapAnthropic(new Anthropic({ apiKey: "sk-lab", baseURL: provider.url, maxRetries: 0 }), { client, ...options });

describe("OpenAI SDK", () => {
  it("records a plain chat completion with usage and model", async () => {
    provider.reset({ kind: "text", text: "Hello there", input: 21, output: 3 });
    await openai().chat.completions.create({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] });
    const spans = await ingest.collected();
    expect(ingest.rejected).toEqual([]);
    const llm = byType(spans, "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0]).toMatchObject({ modelId: "gpt-4o-mini", inputTokens: 21, outputTokens: 3 });
    expect(String(JSON.stringify(llm[0].output))).toContain("Hello there");
  });

  it("records a streamed completion including usage the SDK requested", async () => {
    provider.reset({ kind: "text", text: "streaming words arrive in pieces", input: 30, output: 7 });
    const stream = await openai().chat.completions.create({ model: "gpt-4o-mini", stream: true, messages: [{ role: "user", content: "hi" }] });
    let text = "";
    for await (const chunk of stream) text += chunk.choices[0]?.delta?.content ?? "";
    expect(text).toBe("streaming words arrive in pieces");
    expect(provider.requests[0].body.stream_options).toEqual({ include_usage: true });
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0]).toMatchObject({ inputTokens: 30, outputTokens: 7, output: "streaming words arrive in pieces" });
    expect(llm[0].ttftMs).toBeTypeOf("number");
  });

  it("records streamed tool calls with their joined arguments", async () => {
    provider.reset({ kind: "tools", calls: [{ name: "get_weather", args: { city: "Oslo" } }, { name: "get_time", args: { tz: "CET" } }], input: 40, output: 12 });
    const stream = await openai().chat.completions.create({ model: "gpt-4o", stream: true, messages: [{ role: "user", content: "weather" }] });
    for await (const _ of stream);
    const [llm] = byType(await ingest.collected(), "llm_call");
    const calls = llm.metadata.toolCalls;
    expect(calls.map((c: any) => c.name)).toEqual(["get_weather", "get_time"]);
    expect(JSON.parse(calls[0].arguments)).toEqual({ city: "Oslo" });
    expect(JSON.parse(calls[1].arguments)).toEqual({ tz: "CET" });
  });

  it("records the Responses API, streamed and not", async () => {
    provider.reset({ kind: "text", text: "from responses", input: 8, output: 3 }, { kind: "text", text: "streamed responses", input: 9, output: 4 });
    const ai = openai();
    await ai.responses.create({ model: "gpt-4o-mini", input: "hi" });
    const stream = await ai.responses.create({ model: "gpt-4o-mini", input: "hi", stream: true });
    for await (const _ of stream);
    const llm = byType(await ingest.collected(), "llm_call").sort((a, b) => a.inputTokens - b.inputTokens);
    expect(llm).toHaveLength(2);
    expect(llm[0]).toMatchObject({ inputTokens: 8, outputTokens: 3 });
    expect(llm[1]).toMatchObject({ inputTokens: 9, outputTokens: 4, output: "streamed responses" });
  });

  it("records a provider 500 as an error step and rethrows the original error", async () => {
    provider.reset({ kind: "error", status: 500, message: "model exploded" });
    await expect(openai().chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "x" }] })).rejects.toThrow(/model exploded/);
    const [llm] = byType(await ingest.collected(), "llm_call").concat(byType(ingest.spans, "error"));
    expect(llm.errorType).toBeTruthy();
    expect(llm.errorMessage).toContain("model exploded");
  });

  it("records an early break from a stream as cancelled, not as a success", async () => {
    provider.reset({ kind: "text", text: "a long answer that we stop reading", input: 5, output: 9 });
    const stream = await openai().chat.completions.create({ model: "gpt-4o", stream: true, messages: [{ role: "user", content: "x" }] });
    for await (const _ of stream) break;
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm.errorType).toBe("AbortError");
  });

  it("keeps calls inside traceAgent and span in one tree with the right parents", async () => {
    provider.reset({ kind: "text", text: "a", input: 1, output: 1 }, { kind: "text", text: "b", input: 1, output: 1 });
    const ai = openai();
    const agent = traceAgent(async () => {
      await ai.chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "1" }] });
      await span("tool:lookup", async () => { await ai.chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "2" }] }); });
    }, { ...ingest.config(), name: "lab-agent" });
    await agent();
    const spans = await ingest.collected();
    expect(new Set(spans.map((s) => s.runId)).size).toBe(1);
    expect(isOneTree(spans)).toBe(true);
    expect(byType(spans, "llm_call")).toHaveLength(2);
  });

  it("runs parallel calls from one agent without mixing their parents", async () => {
    provider.reset(...Array.from({ length: 6 }, (_, i) => ({ kind: "text" as const, text: `r${i}`, input: 1, output: 1 })));
    const ai = openai();
    const agent = traceAgent(async () => {
      await Promise.all([1, 2, 3].map((n) => span(`tool-${n}`, async (step) => {
        await new Promise((r) => setTimeout(r, 5 * n));
        await ai.chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: `q${n}` }] });
      })));
    }, { ...ingest.config(), name: "parallel" });
    await agent();
    const spans = await ingest.collected();
    const tools = spans.filter((s) => /^tool-/.test(s.toolName));
    const llm = byType(spans, "llm_call");
    expect(llm).toHaveLength(3);
    const parents = new Set(llm.map((s) => s.parentSpanId));
    expect(parents.size).toBe(3);
    for (const p of parents) expect(tools.some((t) => t.spanId === p)).toBe(true);
  });

  it("redacts secrets and emails from the recorded prompt, but not from the request", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await openai().chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "mail me at jane@example.com with key sk-proj-abcdefghijklmnopqrstuvwx" }] });
    expect(provider.requests[0].body.messages[0].content).toContain("jane@example.com");
    const [llm] = byType(await ingest.collected(), "llm_call");
    const recorded = JSON.stringify(llm.input);
    expect(recorded).not.toContain("jane@example.com");
    expect(recorded).not.toContain("sk-proj-abcdefghijklmnopqrstuvwx");
  });

  it("captureContent false keeps text out of the payload", async () => {
    provider.reset({ kind: "text", text: "private answer", input: 1, output: 1 });
    await openai(ingest.client({ captureContent: false })).chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "private question" }] });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(JSON.stringify(llm)).not.toContain("private");
  });

  it("attaches session and end user from the client", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await openai(ingest.client({ sessionId: "sess-1", endUserId: "user-9" })).chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "x" }] });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ sessionId: "sess-1", endUserId: "user-9" });
  });

  it("prices a call through calculateCost and marks it known", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1000, output: 500 });
    await openai(ingest.client(), { calculateCost: ({ inputTokens, outputTokens }: any) => inputTokens * 1e-6 + outputTokens * 2e-6 }).chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "x" }] });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm.costUsd).toBeCloseTo(0.002, 6);
    expect(llm.metadata.costKnown).toBe(true);
  });
});

describe("Anthropic SDK", () => {
  const params = { model: "claude-sonnet-5-5", max_tokens: 100, messages: [{ role: "user" as const, content: "hi" }] };

  it("records a message with usage including cache reads in the input total", async () => {
    provider.reset({ kind: "text", text: "Hello", input: 12, output: 4, cacheRead: 30 });
    await anthropic().messages.create(params);
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(ingest.rejected).toEqual([]);
    expect(llm).toMatchObject({ modelId: "claude-sonnet-5-5", inputTokens: 42, outputTokens: 4 });
  });

  it("records a streamed message with text, usage and finish reason", async () => {
    provider.reset({ kind: "text", text: "Anthropic stream text", input: 15, output: 6 });
    const stream = await anthropic().messages.create({ ...params, stream: true });
    let text = "";
    for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") text += e.delta.text;
    expect(text).toBe("Anthropic stream text");
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ inputTokens: 15, outputTokens: 6, output: "Anthropic stream text" });
    expect(llm.metadata.finishReason).toBe("end_turn");
  });

  it("records messages.stream() helper output and usage", async () => {
    provider.reset({ kind: "text", text: "helper stream", input: 11, output: 5 });
    const stream = anthropic().messages.stream(params);
    const final = await stream.finalMessage();
    expect(final.content[0]).toMatchObject({ type: "text", text: "helper stream" });
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0]).toMatchObject({ inputTokens: 11, outputTokens: 5, output: "helper stream" });
  });

  it("records streamed tool_use blocks with joined input", async () => {
    provider.reset({ kind: "tools", calls: [{ name: "search", args: { q: "uncoil observability" } }], input: 20, output: 9 });
    const stream = await anthropic().messages.create({ ...params, stream: true });
    for await (const _ of stream);
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm.metadata.toolCalls).toHaveLength(1);
    expect(llm.metadata.toolCalls[0].name).toBe("search");
    expect(JSON.parse(llm.metadata.toolCalls[0].arguments)).toEqual({ q: "uncoil observability" });
    expect(llm.metadata.finishReason).toBe("tool_use");
  });

  it("records an overloaded error with the error type", async () => {
    provider.reset({ kind: "error", status: 529, message: "Overloaded" });
    await expect(anthropic().messages.create(params)).rejects.toThrow(/Overloaded/);
    const spans = await ingest.collected();
    const failed = spans.find((s) => s.errorType);
    expect(failed?.errorMessage).toContain("Overloaded");
  });
});
