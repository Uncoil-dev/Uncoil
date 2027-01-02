import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import { UncoilClient, buildRedactor, span, llmCall, toolCall, traceTools, wrapAnthropic, wrapOpenAI, init, uninit, traceAgent, uncoilMiddleware, UncoilLangGraphHandler } from "../src/index";
import { setContentOffForApp } from "../src/privacy";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
const SECRET = "zebra-secret-text";

type Sent = { url: string; body: Record<string, unknown> };
let sent: Sent[] = [];
const spansSent = () => sent.filter((r) => r.url.endsWith("/api/ingest")).map((r) => r.body);

beforeEach(() => {
  sent = [];
  delete process.env.UNCOIL_CAPTURE_CONTENT;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    sent.push({ url, body: JSON.parse(init.body) });
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.UNCOIL_CAPTURE_CONTENT; });

const make = (config: Record<string, unknown> = {}) => new UncoilClient({ apiKey: KEY, projectId: "proj_1", ...config });

const completion = {
  id: "chat-1", object: "chat.completion", created: 1, model: "test-model",
  choices: [{ index: 0, message: { role: "assistant", content: "hello" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 8, completion_tokens: 3, total_tokens: 11 },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const eventStream = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join("") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });

describe("text that callers and errors bring along", () => {
  it("sends only the names of tool calls when content is off, whatever shape they have", async () => {
    const client = make({ captureContent: false, metadata: { toolCalls: [{ name: "lookup", arguments: SECRET }] } });
    await client.ingest({ runId: "r1", spanType: "llm_call" });
    await client.ingest({ runId: "r1", spanType: "llm_call", metadata: { toolCalls: ["byName", { id: "c1", function: { name: "f", arguments: SECRET } }, { name: "g", args: SECRET }, [SECRET], { name: "h", toJSON: () => SECRET }] } });
    await client.ingest({ runId: "r1", spanType: "error", errorType: SECRET + " was not found" });
    client.feedback("t1", { text: SECRET } as never);
    client.feedback("t1", true);
    await client.flush();
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(spansSent().map((s: any) => s.metadata.toolCalls)).toEqual([[{ name: "lookup" }], ["byName", { id: "c1" }, { name: "g" }, { name: "h" }], [{ name: "lookup" }]]);
    expect(spansSent()[2]!.errorType).toBe("Error");
    expect(sent.slice(3).map((r) => r.body.value)).toEqual(["[not recorded]", true]);
  });

  it.each([true, false])("survives a tool call that throws when read (captureContent %s)", async (captureContent) => {
    const client = make({ captureContent, onError: () => {} });
    const call = { get name(): string { throw new Error("boom"); }, get arguments(): string { throw new Error("boom"); } };
    await expect(client.ingest({ runId: "r1", spanType: "llm_call", input: SECRET, metadata: { toolCalls: [call] } })).resolves.toBeUndefined();
    await client.flush();
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });

  it("handles the rejection of an async redact function, which would end the process", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const client = make({ redact: { fn: (async () => { throw new Error("masking service is down"); }) as never }, onError: () => {} });
      await client.ingest({ runId: "r1", spanType: "llm_call", input: SECRET });
      client.feedback("t1", true, { comment: SECRET });
      await client.flush();
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally { process.off("unhandledRejection", unhandled); }
    expect(unhandled).not.toHaveBeenCalled();
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });
});

describe("UNCOIL_CAPTURE_CONTENT", () => {
  it("is found in a file saved as UTF-16, and .env.local wins without changing the environment", () => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-privacy-"));
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
    const holdsText = () => (make() as unknown as { captureContent: boolean }).captureContent === false;
    try {
      writeFileSync(join(dir, ".env.local"), "UNCOIL_CAPTURE_CONTENT=true\n");
      writeFileSync(join(dir, ".env"), "\ufeffUNCOIL_CAPTURE_CONTENT=false\r\n", "utf16le");
      expect(holdsText()).toBe(false);
      expect(process.env.UNCOIL_CAPTURE_CONTENT).toBeUndefined();
      rmSync(join(dir, ".env.local"));
      expect(holdsText()).toBe(true);
      delete process.env.UNCOIL_CAPTURE_CONTENT;
      writeFileSync(join(dir, ".env"), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("UNCOIL_CAPTURE_CONTENT=false\n# M\u00fcller\n", "latin1")]));
      expect(holdsText()).toBe(true);
      for (const text of ["UNCOIL_CAPTURE_CONTENT=true\nUNCOIL_CAPTURE_CONTENT=false\n", "UNCOIL_CAPTURE_CONTENT: 'false'\n"]) {
        delete process.env.UNCOIL_CAPTURE_CONTENT;
        writeFileSync(join(dir, ".env"), text);
        expect(holdsText()).toBe(true);
      }
      delete process.env.UNCOIL_CAPTURE_CONTENT;
      writeFileSync(join(dir, ".env.local"), "UNCOIL_CAPTURE_CONTENT: true\n"); // with a colon it never turns text on
      expect(holdsText()).toBe(true);
    } finally {
      cwd.mockRestore();
      rmSync(dir, { recursive: true });
    }
  });

  it.each([".env.local", ".env"].flatMap((file) => ["file", "shell", "code"].map((keyIn) => [file, keyIn])))("is followed from %s with the key in the %s", async (file, keyIn) => {
    const dir = mkdtempSync(join(tmpdir(), "uncoil-privacy-"));
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
    // The address in the file may belong to another key, so it only counts next to its own key.
    writeFileSync(join(dir, file), `UNCOIL_CAPTURE_CONTENT=false\n${keyIn === "file" ? `UNCOIL_API_KEY=${KEY}` : "UNCOIL_HOST=https://other.example"}\n`);
    vi.stubEnv("UNCOIL_API_KEY", keyIn === "shell" ? KEY : "");
    vi.stubEnv("UNCOIL_HOST", "");
    try {
      const client = new UncoilClient({ projectId: "proj_1", ...(keyIn === "code" ? { apiKey: KEY } : {}) });
      await span("step", async () => SECRET, { input: SECRET, client });
      await client.flush();
      expect(spansSent().length).toBeGreaterThan(0);
      expect(JSON.stringify(sent)).not.toContain(SECRET);
      expect(sent.every((request) => request.url.startsWith("https://eu.cloud.uncoil.dev/"))).toBe(true);
    } finally {
      cwd.mockRestore();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true });
    }
  });

  it("sends no content for any step kind while keeping the measurements", async () => {
    process.env.UNCOIL_CAPTURE_CONTENT = "Off";
    const client = make();
    await expect(span("agent", async () => {
      await span("lookup", async (step) => { step.setOutput?.(SECRET); return SECRET; }, { input: SECRET, client });
      llmCall({ input: SECRET, output: SECRET, modelId: "model-a", costUsd: 0.02, latencyMs: 40, inputTokens: 11, outputTokens: 7, toolName: "chat" });
      toolCall({ toolName: "search", input: SECRET, output: SECRET, latencyMs: 5 });
      await expect(span("broken", () => { throw new TypeError(SECRET); }, { client })).rejects.toThrow();
      const tools = traceTools({ fail: () => { throw new RangeError(SECRET); } }, { client });
      expect(() => tools.fail(SECRET)).toThrow();
      throw new Error(SECRET);
    }, { root: true, client })).rejects.toThrow();
    await client.flush();
    const spans = spansSent();
    expect(spans.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(spans)).not.toContain(SECRET);
    for (const s of spans) {
      expect(s.input).toBe("");
      expect(s.output).toBe("");
      expect(s).not.toHaveProperty("errorMessage");
      expect(s.metadata.contentRecorded).toBe(false);
    }
    const byName = Object.fromEntries(spans.map((s) => [s.toolName, s]));
    expect(byName.broken.errorType).toBe("TypeError");
    expect(byName.fail.errorType).toBe("RangeError");
    expect(byName.agent).toMatchObject({ spanType: "error", errorType: "Error" });
    expect(typeof byName.agent.latencyMs).toBe("number");
  });

  it.each([false, true])("sends no provider content when streaming is %s", async (stream) => {
    process.env.UNCOIL_CAPTURE_CONTENT = "0";
    const client = make();
    const chunks = [
      { ...completion, object: "chat.completion.chunk", choices: [{ index: 0, delta: { content: "hello" }, finish_reason: null }], usage: null },
      { ...completion, choices: [] },
    ];
    const ok = wrapOpenAI(new OpenAI({ apiKey: "fake", fetch: async () => (stream ? eventStream(chunks) : json(completion)) }), { client });
    const result = await ok.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: SECRET }], stream } as never);
    if (stream) for await (const chunk of result as unknown as AsyncIterable<unknown>) void chunk;
    const failing = wrapOpenAI(new OpenAI({ apiKey: "fake", maxRetries: 0, fetch: async () => json({ error: { message: SECRET, type: "invalid_request_error" } }, 400) }), { client });
    await expect(failing.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: SECRET }] })).rejects.toThrow();
    await client.flush();
    const spans = spansSent();
    expect(JSON.stringify(spans)).not.toContain(SECRET);
    expect(JSON.stringify(spans)).not.toContain("hello");
    const llm = spans.find((s) => s.spanType === "llm_call" && !s.errorType);
    expect(llm).toMatchObject({ inputTokens: 8, outputTokens: 3 });
    expect(spans.some((s) => s.spanType === "llm_call" && s.errorType === "BadRequestError")).toBe(true);
  });

  it("does not take the name of a thrown plain object for an error type", async () => {
    process.env.UNCOIL_CAPTURE_CONTENT = "false";
    const client = make();
    await expect(span("lookup", async () => { throw { name: "Jane", message: "unknown user" }; }, { client })).rejects.toMatchObject({ name: "Jane" });
    await client.flush();
    expect(JSON.stringify(spansSent())).not.toContain("Jane");
    expect(spansSent()[0].errorType).toBe("Error");
  });

  it("keeps streamed tool call arguments out of the metadata", async () => {
    process.env.UNCOIL_CAPTURE_CONTENT = "false";
    const client = make();
    const toolChunk = (function_: Record<string, string>) => ({ ...completion, object: "chat.completion.chunk", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "c1", function: function_ }] }, finish_reason: null }], usage: null });
    const chunks = [toolChunk({ name: "lookup", arguments: `{"q":"${SECRET}"}` }), { ...completion, choices: [] }];
    const ok = wrapOpenAI(new OpenAI({ apiKey: "fake", fetch: async () => eventStream(chunks) }), { client });
    const result = await ok.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: "hi" }], stream: true } as never);
    for await (const chunk of result as unknown as AsyncIterable<unknown>) void chunk;
    await client.flush();
    const llm = spansSent().find((s) => s.spanType === "llm_call");
    expect(JSON.stringify(llm)).not.toContain(SECRET);
    expect(llm?.metadata.toolCalls).toEqual([{ id: "c1", name: "lookup" }]);
  });

  it("masks secrets in recorded tool call arguments", async () => {
    const client = make();
    const args = JSON.stringify({ to: "ana@example.com", apiKey: "sk-xxxxxxxxxxxxxxxxxxxxxxxx" });
    await client.ingest({ runId: "r1", spanType: "llm_call", toolName: "chat", output: args, metadata: { toolCalls: [{ id: "c1", name: "send", arguments: args }, "send"] } });
    await client.flush();
    const [step] = spansSent() as any[];
    expect(step.metadata.toolCalls).toEqual([{ id: "c1", name: "send", arguments: step.output }, "send"]);
    expect(JSON.stringify(step)).not.toMatch(/sk-xxxx|ana@example/);
  });

  it.each([10, 12_000])("sends no tool call arguments, also when they are %s characters long", async (length) => {
    const client = make({ captureContent: false });
    const reply = { model: "c", content: [{ type: "tool_use", id: "t1", name: "write_file", input: { text: SECRET + "x".repeat(length) } }] };
    await wrapAnthropic({ messages: { create: async () => reply } }, { client }).messages.create({ model: "c", messages: [] } as never);
    await client.flush();
    const llm = spansSent().find((s) => s.spanType === "llm_call") as any;
    expect(llm.metadata.toolCalls).toEqual([{ id: "t1", name: "write_file" }]);
    expect(JSON.stringify(spansSent())).not.toContain(SECRET);
  });

  it("leaves tool call arguments out when an integration does not record output", async () => {
    const client = make();
    const reply = { model: "c", content: [{ type: "tool_use", id: "t1", name: "lookup", input: { q: SECRET } }] };
    await wrapAnthropic({ messages: { create: async () => reply } }, { client, captureOutput: false }).messages.create({ model: "c", messages: [] } as never);
    await client.flush();
    const llm = spansSent().find((s) => s.spanType === "llm_call") as any;
    expect(llm.metadata.toolCalls).toEqual([{ id: "t1", name: "lookup" }]);
    expect(JSON.stringify(spansSent())).not.toContain(SECRET);
  });

  it("sends no feedback or score text", async () => {
    const client = make({ captureContent: false });
    client.feedback("t1", SECRET, { comment: SECRET, reason: SECRET });
    client.score("t1", "accuracy", 0.9, { comment: SECRET });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const bodies = sent.filter((r) => r.url.endsWith("/api/feedback")).map((r) => r.body);
    expect(bodies).toHaveLength(2);
    expect(JSON.stringify(bodies)).not.toContain(SECRET);
    expect(bodies[1]).toMatchObject({ name: "accuracy", value: 0.9 });
  });

  it.each([undefined, "", "true", "1", "yes", "on", "maybe"])("keeps capturing for %s", async (value) => {
    if (value !== undefined) process.env.UNCOIL_CAPTURE_CONTENT = value;
    const client = make();
    await client.ingest({ spanType: "llm_call", input: SECRET, output: "answer", latencyMs: 1 });
    const [first] = spansSent();
    expect(first.input).toContain(SECRET);
    expect(first.metadata).not.toHaveProperty("contentRecorded");
  });

  it("reads the variable at client creation and lets the option override it", async () => {
    process.env.UNCOIL_CAPTURE_CONTENT = "false";
    const kept = make({ captureContent: true });
    process.env.UNCOIL_CAPTURE_CONTENT = "no";
    const dropped = make();
    process.env.UNCOIL_CAPTURE_CONTENT = "true";
    await kept.ingest({ runId: "r1", spanType: "llm_call", input: SECRET, output: "a", latencyMs: 1 });
    await dropped.ingest({ runId: "r1", spanType: "llm_call", input: SECRET, output: "a", latencyMs: 1 });
    await Promise.all([kept.flush(), dropped.flush()]);
    const [first, second] = spansSent();
    expect(first.input).toContain(SECRET);
    expect(second.input).toBe("");
  });

  it("does not send text score values or string thumb feedback, but keeps categories", async () => {
    const client = make({ captureContent: false });
    client.score("t1", "tone", SECRET);
    client.feedback("t1", SECRET, { kind: "thumb" });
    client.score("t1", "label", "good", { dataType: "categorical" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const bodies = sent.filter((r) => r.url.endsWith("/api/feedback")).map((r) => r.body);
    expect(bodies).toHaveLength(3);
    expect(JSON.stringify(bodies)).not.toContain(SECRET);
    expect(bodies[2]).toMatchObject({ value: "good" });
  });

  it("does not send stack traces", async () => {
    const client = make({ captureContent: false });
    await client.ingest({ spanType: "error", toolName: "t", errorType: "Error", stackTrace: SECRET } as never);
    await client.flush();
    const [first] = spansSent();
    expect(JSON.stringify(first)).not.toContain(SECRET);
    expect(first).not.toHaveProperty("stackTrace");
  });

  it("keeps a safe error code without the message", async () => {
    const client = make({ captureContent: false });
    const limited = wrapOpenAI(new OpenAI({ apiKey: "fake", maxRetries: 0, fetch: async () => json({ error: { message: SECRET, type: "rate_limit_error" } }, 429) }), { client });
    await expect(limited.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: "hi" }] })).rejects.toThrow();
    await expect(span("fetch", async () => { throw Object.assign(new Error(SECRET), { code: "ECONNRESET" }); }, { client })).rejects.toThrow();
    await expect(span("odd", async () => { throw Object.assign(new Error(SECRET), { code: SECRET, status: 42 }); }, { client })).rejects.toThrow();
    await client.flush();
    const spans = spansSent();
    expect(JSON.stringify(spans)).not.toContain(SECRET);
    const failed = (name: string) => spans.find((s) => s.toolName === name && s.errorType);
    expect(spans.find((s) => s.spanType === "llm_call")?.metadata).toMatchObject({ errorCode: "429" });
    expect(failed("fetch")?.metadata).toMatchObject({ errorCode: "ECONNRESET" });
    expect(failed("odd")?.metadata).not.toHaveProperty("errorCode");
  });

  it("an explicit captureContent: false beats the environment", async () => {
    process.env.UNCOIL_CAPTURE_CONTENT = "true";
    const client = make({ captureContent: false });
    await client.ingest({ spanType: "llm_call", input: SECRET, output: SECRET, latencyMs: 1 });
    await client.flush();
    expect(JSON.stringify(spansSent())).not.toContain(SECRET);
  });
});

it("keeps the deterministic diagnostic corpus and masks mixed values", async () => {
  const { createHash } = await import("node:crypto");
  const { buildRedactor } = await import("../src/index");
  const redact = buildRedactor()!;
  for (let i = 0; i < 10_000; i++) {
    const b = createHash("sha256").update(`uncoil-redaction-v1:${i}`).digest().subarray(0, 16);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = b.toString("hex");
    const id = [h.slice(0,8), h.slice(8,12), h.slice(12,16), h.slice(16,20), h.slice(20)].join("-");
    const value = i % 2 ? id.toUpperCase() : id;
    for (const text of [`id (${value}).`, JSON.stringify({ id: value })]) {
      if (redact(text) !== text) throw new Error(`corpus index ${i}`);
    }
  }
  for (const text of ["basket_total", "skipValidation", "2026-12-16", "2026-12-16T12:34:56Z", "2024-02-29", "12345678-1234-4234-8234-123456789012"]) expect(redact(text)).toBe(text);
  expect(redact("2026-12-16 call +1 (555) 123-4567")).toBe("2026-12-16 call [redacted]");
  expect(redact("12345678-1234-4234-8234-123456789012, 4111 1111 1111 1111")).toBe("12345678-1234-4234-8234-123456789012, [redacted]");
});

it("keeps diagnostics in serialized spans without exposing credentials", async () => {
  const client = make();
  const id = "12345678-1234-4234-8234-123456789012";
  const secret = "sk-" + "synthetic1234567890abcdef";
  await client.ingest({ runId: "redaction", spanType: "tool_call", input: { id, password: id, key: secret }, output: "at 2026-12-16T12:34:56Z email a@example.test" });
  await client.flush();
  const [span] = spansSent();
  expect(String(span.input).includes(id)).toBe(true);
  expect(String(span.input).includes(secret)).toBe(false);
  expect(String(span.output).includes("a@example.test")).toBe(false);
  expect(String(span.output).includes("2026-12-16T12:34:56Z")).toBe(true);
});

describe("masking next to other text", () => {
  const cases: [string, string][] = [
    ["제 번호 010 1234 5678로 전화 주세요", "5678"],
    ["カード4242 4242 4242 4242です", "4242"],
    ["to=alice@example.com+bob@example.org", "bob"],
    ["mail josé@example.com", "example.com"],
    ["card:\n4242 4242 4242 4242", "4242"],
    ["phone:\n+1 415 555 1234", "415"],
    ["my key\nsk-proj-abcdefghijklmnop1234", "abcdefgh"],
    ["header\nBearer abcdefghijklmnop1234", "abcdefgh"],
    ["id card\n12 4242424242424242", "4242424"],
    ["Payments:\n1 4242 4242 4242 4242", "4242"],
    ["Order\n1234 415 555 1234", "555"],
    ["card 4242 4242 4242 4242 12/27", "4242"],
    ["항목12 4242424242424242", "4242424"],
    ["Row\n7 378282246310005입니다", "378282"],
  ];
  it.each(cases)("hides the value in %j as text, in a message list and in tool arguments", async (text, hidden) => {
    const client = make({});
    for (const input of [text, [{ role: "user", content: text }], [{ arguments: JSON.stringify({ q: text }) }]]) {
      await client.ingest({ runId: "r1", spanType: "llm_call", input, latencyMs: 1 } as never);
    }
    await client.flush();
    const sent = JSON.stringify(spansSent().map((s) => s.input));
    expect(sent.split("[redacted]").length).toBeGreaterThan(3);
    expect(sent).not.toContain(hidden);
  });
  it("hides a password in tool arguments inside a message list", async () => {
    const client = make({});
    await client.ingest({ runId: "r1", spanType: "llm_call", input: [{ tool_calls: [{ arguments: JSON.stringify({ password: "hunter2222" }) }] }], latencyMs: 1 } as never);
    await client.ingest({ runId: "r1", spanType: "llm_call", input: [{ body: JSON.stringify([{ arguments: JSON.stringify({ password: "hunter2222" }) }]) }], latencyMs: 1 } as never);
    await client.flush();
    expect(JSON.stringify(spansSent())).not.toContain("hunter");
  });
});

describe("init({ captureContent: false })", () => {
  beforeEach(() => { process.env.UNCOIL_API_KEY = KEY; });
  afterEach(() => { uninit(); setContentOffForApp(false); delete process.env.UNCOIL_API_KEY; vi.restoreAllMocks(); });

  /** Text on every way out: both kinds of client, hand-written steps, tools, model calls, callbacks, errors, feedback and scores. */
  async function useEverything(older: UncoilClient, agentMadeBefore: (question: string) => Promise<string>) {
    const model = new OpenAI({ apiKey: "test", maxRetries: 0, fetch: async () => json(completion) });
    const broken = new OpenAI({ apiKey: "test", maxRetries: 0, fetch: async () => json({ error: { message: SECRET } }, 400) });
    const ask = { model: "test-model", messages: [{ role: "user" as const, content: SECRET }] };
    await agentMadeBefore(SECRET);
    await traceAgent(async (question: string) => {
      await span("lookup", async (step) => { step.setOutput(SECRET); return SECRET; }, { type: "tool", input: SECRET });
      llmCall({ runId: "r", input: SECRET, output: SECRET });
      toolCall({ runId: "r", input: SECRET, output: SECRET });
      await traceTools({ search: async (q: string) => q }).search(SECRET);
      await wrapOpenAI(model).chat.completions.create(ask);
      await wrapOpenAI(broken).chat.completions.create(ask).catch(() => {});
      const middleware = uncoilMiddleware() as any;
      await middleware.wrapGenerate({ doGenerate: async () => ({ text: SECRET, content: [{ type: "text", text: SECRET }], usage: {} }), params: { prompt: [{ role: "user", content: [{ type: "text", text: SECRET }] }] }, model: { provider: "p", modelId: "m" } });
      const handler = new UncoilLangGraphHandler() as any;
      await handler.handleChainStart({ name: "graph" }, { question: SECRET }, "chain-1");
      await handler.handleChainError(new Error(SECRET), "chain-1");
      return question;
    }, { name: "made-after" })(SECRET);
    await traceAgent(async () => { throw new Error(SECRET); }, { name: "failing" })().catch(() => {});
    older.feedback("t1", SECRET, { comment: SECRET });
    older.score("t1", "accuracy", 0.9, { comment: SECRET });
    await older.ingest({ runId: "r", spanType: "llm_call", input: SECRET, output: SECRET, metadata: { toolCalls: [{ name: "f", arguments: SECRET }] } });
    const { flush } = await import("../src/index");
    await flush();
    await older.flush();
  }
  const before = () => [make({ captureAllText: true }), traceAgent(async (q: string) => q, { name: "made-before", captureAllText: true })] as const;

  it("keeps text out of everything the SDK sends, also from clients made earlier", async () => {
    const [older, agent] = before();
    init({ captureContent: false });
    await useEverything(older, agent);
    expect(spansSent().length).toBeGreaterThan(10);
    expect(spansSent().every((s: any) => s.metadata.contentRecorded === false)).toBe(true);
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });

  it("sends that same text without the setting, so the test above can fail", async () => {
    const [older, agent] = before();
    init();
    await useEverything(older, agent);
    expect(spansSent().filter((s) => JSON.stringify(s).includes(SECRET)).length).toBeGreaterThan(10);
  });

  it("stays off after uninit() and a later init(), until text is asked for", async () => {
    const client = make();
    const send = async () => { sent = []; await client.ingest({ runId: "r", spanType: "llm_call", input: SECRET }); return JSON.stringify(sent).includes(SECRET); };
    init({ captureContent: false });
    expect(await send()).toBe(false);
    uninit();
    init();
    expect(await send()).toBe(false);
    init({ captureContent: true });
    expect(await send()).toBe(true);
  });

  it.each(["false", "0", "no", " Off "])("reads the text %j as off, and null as not given", async (value) => {
    const client = make();
    init({ captureContent: value } as never);
    init({ captureContent: null } as never);
    await client.ingest({ runId: "r", spanType: "llm_call", input: SECRET });
    expect(spansSent()).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain(SECRET);
  });

  it("names options that init() does not use", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    init({ captureContents: false, enabled: false } as never);
    expect(warn.mock.calls.flat().join()).toMatch(/does not use captureContents, enabled\. Runs are still recorded.*UNCOIL_DISABLED=true/);
    warn.mockClear();
    init({ name: "a", captureInput: true, captureOutput: true, calculateCost: () => 0 });
    expect(warn.mock.calls.flat().join()).not.toContain("does not use");
  });
});

it.each([
  ["a wrapped client", {}, { captureContent: false }],
  ["a wrapped client, as text", {}, { captureContent: "false" }],
  ["an UncoilClient, as text", { captureContent: "false" }, {}],
])("captureContent: false on %s keeps the text of its calls out", async (_, config, options) => {
  const client = make(config);
  const model = wrapOpenAI(new OpenAI({ apiKey: "test", fetch: async () => json(completion) }), { client, ...options } as never);
  await model.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: SECRET }] });
  await client.flush();
  expect(spansSent().length).toBeGreaterThan(0);
  expect(JSON.stringify(sent)).not.toMatch(new RegExp(`${SECRET}|hello`));
});

it("does not take decimals for a card number", () => {
  const redact = buildRedactor({})!;
  for (const text of ['{"durationSeconds": 0.5647800668523641}', "[-0.5647800668523641, 12.5647800668523641]", "0.5647800668523641 3"]) expect(redact(text)).toBe(text);
  expect(redact("0.5647800668523641 4242 4242 4242 4242")).toBe("0.5647800668523641 [redacted]");
  expect(redact("$0.4242 4242 4242 4242")).toBe("$0.[redacted]");
  expect(redact("1.4242424242424242")).toBe("1.[redacted]");
  expect(redact("card.4242424242424242")).toBe("card.[redacted]");
});
