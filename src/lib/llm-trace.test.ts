import assert from "node:assert/strict";
import test from "node:test";
import { completeWithFallback, streamWithFallback } from "./llm-chain.ts";
import { anthropicUsage, openAiUsage, setTraceSinkForTests, streamUsage, tracedProviderCall, type Usage } from "./llm-trace.ts";

type Span = Record<string, unknown> & { metadata?: Record<string, unknown> };
const prompt = { system: "s", user: "u", maxOutputTokens: 50 };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const sse = (events: unknown[]) => new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n", { status: 200 });

function record() {
  const spans: Span[] = [];
  setTraceSinkForTests({ ingest: (span) => { spans.push(span as unknown as Span); } });
  return spans;
}
function stub(handler: (url: string, body: Record<string, unknown>) => Response) {
  const original = globalThis.fetch;
  const quiet = console.error;
  console.error = () => {};
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => handler(String(input), JSON.parse(String(init?.body ?? "{}")))) as typeof fetch;
  return () => { globalThis.fetch = original; console.error = quiet; setTraceSinkForTests(undefined); };
}
const llmSpans = (spans: Span[]) => spans.filter((span) => span.spanType === "llm_call");

test("reads OpenAI-compatible usage, the response model and a provider-reported cost", () => {
  assert.deepEqual(openAiUsage({ model: "gpt-4o-mini-2024-07-18", usage: { prompt_tokens: 120, completion_tokens: 30, cost: 0.0004 } }), { inputTokens: 120, outputTokens: 30, costUsd: 0.0004, model: "gpt-4o-mini-2024-07-18" });
  assert.deepEqual(openAiUsage({ usage: { input_tokens: 7, output_tokens: 2 } }), { inputTokens: 7, outputTokens: 2, costUsd: undefined, model: undefined });
  assert.deepEqual(openAiUsage({ choices: [] }), { inputTokens: undefined, outputTokens: undefined, costUsd: undefined, model: undefined });
});

test("reads Anthropic input_tokens and output_tokens", () => {
  assert.deepEqual(anthropicUsage({ model: "claude-haiku-5-5", usage: { input_tokens: 512, output_tokens: 64 } }), { inputTokens: 512, outputTokens: 64, model: "claude-haiku-5-5" });
});

test("folds Anthropic stream events: input on message_start, the running output count on message_delta", () => {
  let usage: Usage = {};
  for (const event of [
    { type: "message_start", message: { model: "claude-haiku-5-5", usage: { input_tokens: 40, output_tokens: 1 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "hi" } },
    { type: "message_delta", usage: { output_tokens: 15 } },
  ]) usage = streamUsage(usage, event);
  assert.deepEqual(usage, { inputTokens: 40, outputTokens: 15, costUsd: undefined, model: "claude-haiku-5-5" });
});

test("a non-streaming call records one trace with the exact model and token counts", async () => {
  const spans = record();
  const restore = stub(() => json(200, { model: "gpt-4o-mini-2024-07-18", choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 1000, completion_tokens: 500 } }));
  try {
    const result = await completeWithFallback("Ask AI", { openai: "k" }, { openai: "gpt-4o-mini" }, prompt);
    assert.equal(result.text, "ok");
    const [call] = llmSpans(spans);
    const root = spans.find((span) => span.spanType === "run_end");
    assert.equal(spans.length, 2);
    assert.equal(call.runId, root?.runId);
    assert.equal(call.parentSpanId, root?.spanId);
    assert.deepEqual([call.modelId, call.inputTokens, call.outputTokens, call.costUsd], ["gpt-4o-mini-2024-07-18", 1000, 500, undefined]);
    assert.equal(call.metadata?.usage, "reported");
    assert.equal(call.metadata?.requestedModel, "gpt-4o-mini");
  } finally { restore(); }
});

test("an OpenAI stream asks for usage and records it from the final chunk, text unchanged", async () => {
  const spans = record();
  let sent: Record<string, unknown> = {};
  const restore = stub((_url, body) => {
    sent = body;
    return sse([{ model: "gpt-5-mini", choices: [{ delta: { content: "Hel" } }] }, { choices: [{ delta: { content: "lo" } }] }, { choices: [], usage: { prompt_tokens: 9, completion_tokens: 2 } }]);
  });
  try {
    const pieces: string[] = [];
    const result = await streamWithFallback("Assistant", { openai: "k" }, { openai: "gpt-5-mini" }, prompt, (piece) => pieces.push(piece));
    assert.deepEqual([result.text, pieces], ["Hello", ["Hel", "lo"]]);
    assert.deepEqual(sent.stream_options, { include_usage: true });
    const [call] = llmSpans(spans);
    assert.deepEqual([call.modelId, call.inputTokens, call.outputTokens, call.metadata?.streaming], ["gpt-5-mini", 9, 2, true]);
  } finally { restore(); }
});

test("retry and fallback stay one trace with one step per provider request", async () => {
  process.env.ASK_AI_ALT_BASE_URL = "https://alt.example/v1";
  process.env.ASK_AI_ALT_MODELS_ALLOWED = "alt-free";
  const spans = record();
  let requests = 0;
  const restore = stub((url) => {
    requests += 1;
    return url.startsWith("https://alt.example") ? json(503, { error: { message: "down" } }) : json(200, { choices: [{ message: { content: "answer" } }], usage: { prompt_tokens: 3, completion_tokens: 4 } });
  });
  try {
    const result = await completeWithFallback("Ask AI", { alt: "a", openai: "o" }, { alt: "alt-free", openai: "gpt-4o-mini" }, prompt);
    assert.deepEqual([result.text, result.provider], ["answer", "openai"]);
    const calls = llmSpans(spans);
    const roots = spans.filter((span) => span.spanType === "run_end");
    assert.equal(requests, 3);
    assert.equal(calls.length, 3);
    assert.equal(roots.length, 1);
    assert.equal(new Set(calls.map((call) => call.spanId)).size, 3);
    assert.ok(calls.every((call) => call.runId === roots[0].runId && call.parentSpanId === roots[0].spanId));
    assert.deepEqual(calls.map((call) => call.metadata?.role), ["first", "retry", "fallback"]);
    assert.deepEqual(calls.map((call) => call.errorType ?? null), ["provider_error", "provider_error", null]);
  } finally {
    restore();
    delete process.env.ASK_AI_ALT_BASE_URL;
    delete process.env.ASK_AI_ALT_MODELS_ALLOWED;
  }
});

test("a provider error without usage is marked unavailable, never given counts or a cost", async () => {
  const spans = record();
  const restore = stub(() => json(429, { error: { message: "You exceeded your current quota" } }));
  try {
    const result = await completeWithFallback("Ask AI", { openai: "k" }, {}, prompt);
    assert.deepEqual(result.failures, ["quota"]);
    const [call] = llmSpans(spans);
    assert.equal(call.errorType, "provider_quota");
    assert.equal(call.metadata?.usage, "unavailable");
    assert.ok(!("inputTokens" in call) && !("outputTokens" in call) && !("costUsd" in call));
    assert.ok(!JSON.stringify(spans).includes("exceeded"), "provider messages and prompts stay out of telemetry");
  } finally { restore(); }
});

test("a timeout is recorded as one failed step and the caller still gets its fallback", async () => {
  const spans = record();
  const restore = stub(() => { throw Object.assign(new Error("slow"), { name: "TimeoutError" }); });
  try {
    const result = await completeWithFallback("Ask AI", { openai: "k" }, {}, prompt);
    assert.deepEqual([result.text, result.failures], ["", ["error"]]);
    assert.deepEqual(llmSpans(spans).map((call) => call.errorType), ["provider_timeout"]);
  } finally { restore(); }
});

test("telemetry that throws never changes the provider result", async () => {
  setTraceSinkForTests({ ingest: () => { throw new Error("telemetry down"); } });
  const restore = stub(() => json(200, { choices: [{ message: { content: "still here" } }] }));
  try {
    assert.equal((await completeWithFallback("Ask AI", { openai: "k" }, {}, prompt)).text, "still here");
    assert.equal(await tracedProviderCall({ provider: "anthropic", model: "m" }, async () => ({ value: 42, usage: null })), 42);
  } finally { restore(); }
});

test("without a key nothing is recorded and calls run as before", async () => {
  setTraceSinkForTests(null);
  const restore = stub(() => json(200, { choices: [{ message: { content: "plain" } }] }));
  try {
    assert.equal((await completeWithFallback("Ask AI", { openai: "k" }, {}, prompt)).text, "plain");
  } finally { restore(); }
});
