import { beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, wrapGoogleGenAI } from "../src/index";

// Shaped like @google/genai: `models` holds arrow-function properties, not prototype methods.
const reply = (parts: unknown[], extra: Record<string, unknown> = {}) => ({
  candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
  modelVersion: "gemini-test-001",
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3, totalTokenCount: 18 },
  ...extra,
});
const fakeClient = (models: Record<string, unknown>) => ({ vertexai: false, models });

const records: any[] = [];
const telemetry = new UncoilClient({ apiKey: "test-key" });
telemetry.ingest = vi.fn(async (data: any) => { records.push({ ...data }); });
const llm = () => records.filter((r) => r.spanType === "llm_call");

beforeEach(() => records.splice(0));

describe("wrapGoogleGenAI", () => {
  it("records a generateContent call and returns the result unchanged", async () => {
    const response = reply([{ text: "Hi " }, { text: "there" }]);
    const ai = wrapGoogleGenAI(fakeClient({ generateContent: async () => response }), { client: telemetry });
    expect(await (ai as any).models.generateContent({ model: "gemini-test", contents: "hello" })).toBe(response);
    expect(llm()).toHaveLength(1);
    expect(llm()[0]).toMatchObject({ modelId: "gemini-test-001", input: "hello", output: "Hi there", inputTokens: 10, outputTokens: 8 });
    expect(llm()[0].metadata).toMatchObject({ provider: "google", finishReason: "STOP" });
  });

  it("records function calls, keeps the system prompt, and tags a cut-off reply", async () => {
    const response = reply([{ functionCall: { id: "c1", name: "getWeather", args: { city: "Oslo" } } }]);
    response.candidates[0].finishReason = "MAX_TOKENS";
    const ai = wrapGoogleGenAI(fakeClient({ generateContent: async () => response }), { client: telemetry });
    await (ai as any).models.generateContent({ model: "gemini-test", contents: "weather?", config: { systemInstruction: "Be brief" } });
    expect(llm()[0].input).toEqual({ systemInstruction: "Be brief", contents: "weather?" });
    expect(llm()[0].metadata.toolCalls).toEqual([{ id: "c1", name: "getWeather", arguments: '{"city":"Oslo"}' }]);
    expect(llm()[0].tags).toContain("truncated");
  });

  it("records an error and rethrows it", async () => {
    const failure = Object.assign(new Error("quota exceeded"), { name: "ApiError" });
    const ai = wrapGoogleGenAI(fakeClient({ generateContent: async () => { throw failure; } }), { client: telemetry });
    await expect((ai as any).models.generateContent({ model: "gemini-test", contents: "x" })).rejects.toBe(failure);
    expect(llm()[0]).toMatchObject({ errorType: "ApiError", errorMessage: "quota exceeded" });
  });

  it("observes a stream chunk by chunk and takes usage from the last chunk", async () => {
    async function* chunks() {
      yield { candidates: [{ content: { parts: [{ text: "Hel" }] } }] };
      yield reply([{ text: "lo" }]);
    }
    const ai = wrapGoogleGenAI(fakeClient({ generateContentStream: async () => chunks() }), { client: telemetry });
    const seen: unknown[] = [];
    for await (const chunk of await (ai as any).models.generateContentStream({ model: "gemini-test", contents: "hi" })) seen.push(chunk);
    expect(seen).toHaveLength(2);
    expect(llm()).toHaveLength(1);
    expect(llm()[0]).toMatchObject({ output: "Hello", inputTokens: 10, outputTokens: 8 });
    expect(llm()[0].ttftMs).toBeDefined();
  });

  it("records a stream stopped early as cancelled, and leaves other client members alone", async () => {
    async function* chunks() { yield reply([{ text: "a" }]); yield reply([{ text: "b" }]); }
    const upload = async () => "uploaded";
    const ai: any = wrapGoogleGenAI(fakeClient({ generateContentStream: async () => chunks(), upload }), { client: telemetry });
    for await (const _ of await ai.models.generateContentStream({ model: "m", contents: "x" })) break;
    expect(llm()[0].errorType).toBe("AbortError");
    expect(await ai.models.upload()).toBe("uploaded");
    expect(ai.vertexai).toBe(false);
  });

  it("does not capture content when capture is off", async () => {
    const ai = wrapGoogleGenAI(fakeClient({ generateContent: async () => reply([{ text: "secret" }]) }), { client: telemetry, captureInput: false, captureOutput: false });
    await (ai as any).models.generateContent({ model: "m", contents: "private" });
    expect(llm()[0]).toMatchObject({ input: "[not captured]", output: "[not captured]" });
  });

  it("says once that chats are not recorded, and returns them unchanged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const raw = { ...fakeClient({ generateContent: async () => reply([{ text: "hi" }]) }), chats: { create: () => "chat" } };
    const ai: any = wrapGoogleGenAI(raw, { client: new UncoilClient({ apiKey: "test-key" }) });
    const said = () => warn.mock.calls.filter(([text]) => String(text).includes("ai.chats of a wrapped Gemini client are not recorded"));
    await ai.models.generateContent({ model: "m", contents: "x" });
    expect(said()).toHaveLength(0);
    expect(ai.chats).toBe(raw.chats);
    expect(ai.chats.create()).toBe("chat");
    expect(said()).toHaveLength(1);
    warn.mockRestore();
  });
});
