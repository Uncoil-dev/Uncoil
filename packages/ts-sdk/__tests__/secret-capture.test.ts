import { describe, expect, it, vi } from "vitest";
import { UncoilClient } from "../src/index";
import { wrapAnthropic, wrapOpenAI } from "../src/integrations/providers";
import { wrapGoogleGenAI } from "../src/integrations/google-genai";
import { uncoilMiddleware } from "../src/integrations/vercel-ai";

const SECRET = "sk-xxxxxxxxxxxxxxxxxxxxxxxx";
const BASIC = "Basic c2VjcmV0dXNlcjpzZWNyZXRwYXNz";
const COOKIE = "session=hunter2hunter2hunter2";

function telemetry() {
  const sent: any[] = [];
  const client = new UncoilClient({ apiKey: "test-key" });
  client.ingest = vi.fn(async (data: any) => { sent.push({ ...data }); }) as any;
  return { sent, client };
}

/** Request options a caller may pass alongside a prompt; none of it should reach a recorded span. */
const requestHeaders = { Authorization: BASIC, Cookie: COOKIE, "x-api-key": SECRET };
const clientConfig = { apiKey: SECRET, baseURL: `https://user:${SECRET}@proxy.example.com/v1`, defaultHeaders: requestHeaders };

function expectClean(sent: any[]) {
  expect(sent.length).toBeGreaterThan(0);
  const text = JSON.stringify(sent);
  for (const secret of [SECRET, BASIC, COOKIE, "c2VjcmV0dXNlcjpzZWNyZXRwYXNz", "hunter2hunter2hunter2"]) expect(text).not.toContain(secret);
}

describe("secrets in client configuration and request headers", () => {
  it("keeps them out of wrapped OpenAI spans", async () => {
    const { sent, client } = telemetry();
    const create = vi.fn(async () => ({ choices: [{ message: { content: "ok" } }], headers: requestHeaders }));
    const wrapped = wrapOpenAI({ ...clientConfig, chat: { completions: { create } } }, { client });
    await wrapped.chat.completions.create({ model: "m", messages: [{ role: "user", content: "hi" }], headers: requestHeaders });
    expectClean(sent);
  });

  it("keeps them out of wrapped Anthropic spans", async () => {
    const { sent, client } = telemetry();
    const create = vi.fn(async () => ({ content: [{ type: "text", text: "ok" }] }));
    const wrapped = wrapAnthropic({ ...clientConfig, messages: { create } }, { client });
    await wrapped.messages.create({ model: "m", messages: [{ role: "user", content: "hi" }], headers: requestHeaders });
    expectClean(sent);
  });

  it("keeps them out of wrapped Google GenAI spans", async () => {
    const { sent, client } = telemetry();
    const generateContent = vi.fn(async () => ({ text: "ok" }));
    const wrapped = wrapGoogleGenAI({ ...clientConfig, models: { generateContent } }, { client });
    await wrapped.models.generateContent({ model: "m", contents: "hi", config: { httpOptions: { headers: requestHeaders } } });
    expectClean(sent);
  });

  it("keeps them out of Vercel AI spans", async () => {
    const { sent, client } = telemetry();
    const middleware = uncoilMiddleware({ client });
    await middleware.wrapGenerate({
      doGenerate: async () => ({ content: [{ type: "text", text: "ok" }], finishReason: "stop" }),
      params: { prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }], headers: requestHeaders },
      model: { provider: "openai.chat", modelId: "m" },
    });
    expectClean(sent);
  });
});
