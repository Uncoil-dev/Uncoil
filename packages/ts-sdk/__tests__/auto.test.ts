import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import nodeModule, { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { initTargets } from "../src/integrations/auto";
import * as sdk from "../src/index";
import EsmOpenAI from "openai";
import { init, uninit, wrapOpenAI, UncoilClient } from "../src/index";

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
  it("records provider errors and rethrows them", async () => {
    await init({ client: telemetry }).ready;
    const ai = new OpenAI({ apiKey: "fake", maxRetries: 0, fetch: async () => new Response(JSON.stringify({ error: { message: "bad" } }), { status: 400, headers: { "content-type": "application/json" } }) });
    await expect(ai.chat.completions.create({ model: "test-model", messages: [] })).rejects.toThrow();
    expect(llms()[0].errorMessage).toBeTruthy();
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
