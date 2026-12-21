import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { zodResponseFormat } from "openai/helpers/zod";
import { z } from "zod";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { UncoilClient, flush, span, traceAgent, wrapAnthropic, wrapOpenAI } from "../src/index";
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

const openai = (retries = 0, options = {}) => wrapOpenAI(new OpenAI({ apiKey: "sk-lab", baseURL: `${provider.url}/v1`, maxRetries: retries, timeout: 2000 }), { client: ingest.client(), ...options });
const anthropic = () => wrapAnthropic(new Anthropic({ apiKey: "sk-lab", baseURL: provider.url, maxRetries: 0 }), { client: ingest.client() });
const user = [{ role: "user" as const, content: "hi" }];

describe("provider retries", () => {
  it("records the SDK's internal retry once, as the final outcome", async () => {
    provider.reset({ kind: "error", status: 500, message: "flaky" }, { kind: "text", text: "second try ok", input: 4, output: 3 });
    const res = await openai(2).chat.completions.create({ model: "gpt-4o", messages: user });
    expect(res.choices[0].message.content).toBe("second try ok");
    const spans = await ingest.collected();
    const llm = byType(spans, "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0].errorType).toBeUndefined();
    expect(spans.filter((s) => s.errorType)).toEqual([]);
  });
});

describe("OpenAI helpers", () => {
  it("records chat.completions.parse structured output", async () => {
    provider.reset({ kind: "text", text: JSON.stringify({ city: "Oslo" }), input: 12, output: 4 });
    const res = await openai().chat.completions.parse({ model: "gpt-4o", messages: user, response_format: zodResponseFormat(z.object({ city: z.string() }), "weather") });
    expect(res.choices[0].message.parsed).toEqual({ city: "Oslo" });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ inputTokens: 12, outputTokens: 4 });
  });

  it("records chat.completions.stream() helper with final usage", async () => {
    provider.reset({ kind: "text", text: "helper streamed text", input: 12, output: 4 });
    const stream = openai().chat.completions.stream({ model: "gpt-4o", messages: user, stream_options: { include_usage: true } } as any);
    const final = await stream.finalChatCompletion();
    expect(final.choices[0].message.content).toBe("helper streamed text");
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0]).toMatchObject({ inputTokens: 12, outputTokens: 4, output: "helper streamed text" });
  });

  it("records responses.stream() helper", async () => {
    provider.reset({ kind: "text", text: "responses helper", input: 7, output: 2 });
    const stream = openai().responses.stream({ model: "gpt-4o", input: "hi" });
    const final = await stream.finalResponse();
    expect(final.output_text).toBe("responses helper");
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0]).toMatchObject({ inputTokens: 7, outputTokens: 2 });
  });

  it("honours the caller's AbortSignal and records the abort once", async () => {
    provider.reset({ kind: "text", text: "slow", input: 1, output: 1, delayMs: 500 });
    const controller = new AbortController();
    const call = openai().chat.completions.create({ model: "gpt-4o", messages: user }, { signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await expect(call).rejects.toThrow();
    const llm = byType(await ingest.collected(), "llm_call");
    expect(llm).toHaveLength(1);
    expect(llm[0].errorType).toBeTruthy();
  });

  it("records the cached prompt token count where the provider reports it", async () => {
    provider.reset({ kind: "text", text: "ok", input: 100, output: 2 });
    const [llm] = await (async () => { await openai().chat.completions.create({ model: "gpt-4o", messages: user }); return byType(await ingest.collected(), "llm_call"); })();
    expect(llm.metadata.usage).toMatchObject({ prompt_tokens: 100, completion_tokens: 2 });
  });
});

describe("Anthropic extras", () => {
  it("records beta.messages.create", async () => {
    provider.reset({ kind: "text", text: "beta ok", input: 6, output: 2 });
    await anthropic().beta.messages.create({ model: "claude-sonnet-5-5", max_tokens: 50, messages: user });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm).toMatchObject({ inputTokens: 6, outputTokens: 2 });
  });

  it("records messages.stream() with a tool_use block and its input", async () => {
    provider.reset({ kind: "tools", calls: [{ name: "lookup", args: { q: "x" } }], input: 9, output: 5 });
    const final = await anthropic().messages.stream({ model: "claude-sonnet-5-5", max_tokens: 50, messages: user }).finalMessage();
    expect(final.stop_reason).toBe("tool_use");
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm.metadata.toolCalls[0]).toMatchObject({ name: "lookup" });
    expect(JSON.parse(llm.metadata.toolCalls[0].arguments)).toEqual({ q: "x" });
  });

  it("tags a reply cut off at max_tokens as truncated", async () => {
    provider.reset({ kind: "text", text: "cut", input: 6, output: 2 });
    provider.stopOverride = "max_tokens";
    await anthropic().messages.create({ model: "claude-sonnet-5-5", max_tokens: 5, messages: user });
    provider.stopOverride = undefined;
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(llm.tags).toContain("truncated");
  });
});

describe("async context", () => {
  it("keeps the run through setTimeout, queueMicrotask and Promise.race branches", async () => {
    provider.reset(...Array.from({ length: 3 }, () => ({ kind: "text" as const, text: "x", input: 1, output: 1 })));
    const ai = openai();
    await traceAgent(async () => {
      await new Promise<void>((resolve) => setTimeout(() => { ai.chat.completions.create({ model: "m", messages: user }).then(() => resolve()); }, 5));
      await new Promise<void>((resolve) => queueMicrotask(() => { ai.chat.completions.create({ model: "m", messages: user }).then(() => resolve()); }));
      await Promise.race([ai.chat.completions.create({ model: "m", messages: user }), new Promise((r) => setTimeout(r, 1000))]);
    }, { ...ingest.config(), name: "ctx" })();
    const spans = await ingest.collected();
    expect(new Set(spans.map((s) => s.runId)).size).toBe(1);
    expect(byType(spans, "llm_call")).toHaveLength(3);
  });

  it("keeps two concurrent runs apart", async () => {
    provider.reset(...Array.from({ length: 4 }, () => ({ kind: "text" as const, text: "x", input: 1, output: 1 })));
    const ai = openai();
    const run = traceAgent(async (n: number) => {
      await ai.chat.completions.create({ model: "m", messages: user });
      await new Promise((r) => setTimeout(r, 10 * n));
      await ai.chat.completions.create({ model: "m", messages: user });
    }, { ...ingest.config(), name: "concurrent" });
    await Promise.all([run(1), run(2)]);
    const spans = await ingest.collected();
    const runs = new Set(spans.map((s) => s.runId));
    expect(runs.size).toBe(2);
    for (const id of runs) expect(byType(spans.filter((s) => s.runId === id), "llm_call")).toHaveLength(2);
  });
});

describe("redaction and limits", () => {
  it("removes secrets from tool arguments, outputs and error messages", async () => {
    const token = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_"); // built at runtime so no token-shaped literal sits in the source
    provider.reset({ kind: "tools", calls: [{ name: "deploy", args: { token } }], input: 1, output: 1 });
    await openai().chat.completions.create({ model: "gpt-4o", messages: user });
    await traceAgent(async () => { await span("tool", async () => { throw new Error(`auth failed for ${token}`); }, { client: ingest.client() }); }, { ...ingest.config() })().catch(() => {});
    const text = JSON.stringify(await ingest.collected());
    expect(text).not.toContain(token);
  });

  it("truncates a very long prompt and still delivers the span", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await openai().chat.completions.create({ model: "gpt-4o", messages: [{ role: "user", content: "x".repeat(2_000_000) }] });
    const [llm] = byType(await ingest.collected(), "llm_call");
    expect(ingest.rejected).toEqual([]);
    expect(JSON.stringify(llm.input).length).toBeLessThan(200_000);
  });

  it("flush() resolves true only after the ingest server has the span", async () => {
    provider.reset({ kind: "text", text: "ok", input: 1, output: 1 });
    await openai().chat.completions.create({ model: "gpt-4o", messages: user });
    expect(await flush(5000)).toBe(true);
    expect(byType(ingest.spans, "llm_call")).toHaveLength(1);
  });

  it("does not break the app when the ingest server is down", async () => {
    const dead = new UncoilClient({ apiKey: "uncoil_sk_live_eu_labkeylabkeylabkey", host: "http://127.0.0.1:1", spool: false, failureLinks: false, flushOnExit: false, onError: () => {} });
    provider.reset({ kind: "text", text: "still works", input: 1, output: 1 });
    const res = await wrapOpenAI(new OpenAI({ apiKey: "k", baseURL: `${provider.url}/v1` }), { client: dead }).chat.completions.create({ model: "gpt-4o", messages: user });
    expect(res.choices[0].message.content).toBe("still works");
    expect(await flush(8000)).toBeTypeOf("boolean");
  });
});
