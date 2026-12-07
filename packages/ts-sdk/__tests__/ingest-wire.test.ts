import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import OpenAI from "openai";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validatePayload } from "../../../src/lib/ingest-payload";
import { span, traceAgent, wrapOpenAI, type UncoilError } from "../src/index";

// A local stand-in for POST /api/ingest that applies the app's own payload validation to every span the SDK sends.
const KEY = "uncoil_sk_live_xxxxxxxxxxxx";
const received: Record<string, any>[] = [];
const rejected: { error: string; body: unknown }[] = [];
const authHeaders: (string | undefined)[] = [];
let server: Server;
let host = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      authHeaders.push(req.headers.authorization);
      const reply = (status: number, body: object) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      if (req.method !== "POST" || req.url !== "/api/ingest") return reply(404, { error: "not found" });
      if (req.headers.authorization !== `Bearer ${KEY}`) return reply(401, { error: "unauthorized" });
      const body = JSON.parse(raw);
      const result = validatePayload(body);
      if (!result.ok) { rejected.push({ error: result.error, body }); return reply(400, { error: result.error }); }
      received.push(result.payload);
      reply(200, { ok: true });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const chatCompletion = {
  id: "chat-1", object: "chat.completion", created: 1, model: "test-model",
  choices: [{ index: 0, message: { role: "assistant", content: "It is 4C in Oslo." }, finish_reason: "stop" }],
  usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
};

describe("SDK to ingest wire format", () => {
  it("sends a traced run the ingest route accepts, with links, tokens, cost, user and session", async () => {
    const warnings: string[] = [];
    const agent = traceAgent(
      async (question: string) => {
        const ai = wrapOpenAI(
          new OpenAI({ apiKey: "fake-provider-key", fetch: async () => new Response(JSON.stringify(chatCompletion), { headers: { "content-type": "application/json" } }) }),
          { calculateCost: () => 0.002 },
        );
        await ai.chat.completions.create({ model: "test-model", messages: [{ role: "user", content: question }] });
        return span("get_weather", async () => ({ tempC: 4 }), { type: "tool", input: { city: "Oslo" } });
      },
      { apiKey: KEY, host, name: "weather-agent", endUserId: "user_1", sessionId: "session_1", onError: (e) => warnings.push(e.message) },
    );
    // The provider wrapper records on the shared client, so point it at this server too.
    process.env.UNCOIL_API_KEY = KEY;
    process.env.UNCOIL_HOST = host;
    await agent("Weather in Oslo?");
    const { flush } = await import("../src/index");
    await flush();

    expect(rejected).toEqual([]);
    expect(warnings).toEqual([]);
    expect(authHeaders.every((h) => h === `Bearer ${KEY}`)).toBe(true);
    const runIds = new Set(received.map((s) => s.runId));
    expect(runIds.size).toBe(1);
    const root = received.find((s) => s.parentSpanId === undefined)!;
    expect(root).toMatchObject({ traceName: "weather-agent", endUserId: "user_1", sessionId: "session_1" });
    const tool = received.find((s) => s.toolName === "get_weather")!;
    expect(tool.parentSpanId).toBe(root.spanId);
    expect(new Set(received.map((s) => s.spanId)).size).toBe(received.length);
    const llm = received.find((s) => s.spanType === "llm_call");
    expect(llm).toMatchObject({ inputTokens: 12, outputTokens: 4, costUsd: 0.002, parentSpanId: root.spanId });
  });

  it("trims tags over the ingest limits so spans still arrive, and warns once", async () => {
    received.length = 0;
    const errors: UncoilError[] = [];
    const tags = ["x".repeat(70), ...Array.from({ length: 24 }, (_, i) => `tag-${i}`)];
    const agent = traceAgent(async () => "ok", { apiKey: KEY, host, name: "tagged-agent", tags, onError: (e) => errors.push(e) });
    await agent();
    await agent();
    const { flush } = await import("../src/index");
    await flush();

    expect(rejected).toEqual([]);
    const tagged = received.filter((s) => s.traceName === "tagged-agent");
    expect(tagged.length).toBe(2);
    for (const s of tagged) expect(s.tags).toEqual(["x".repeat(64), ...tags.slice(1, 20)]);
    expect(errors.map((e) => e.code)).toEqual(["bad_tags"]);
  });
});
