import { afterEach, describe, expect, it, vi } from "vitest";
import { UncoilClient } from "../src/index";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
const HOST = "https://prompts.example.test";
const PROMPT = {
  prompt: { id: "p1", name: "support agent", type: "text" as const },
  version: { id: "v3", version: 3, content: "Hello {{name}}", variables: ["name"], labels: ["production"], createdAt: 1 },
};

function mockFetch(status: number, body: unknown) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(body), { status });
  }));
  return calls;
}

const client = () => new UncoilClient({ apiKey: KEY, host: HOST });

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("getPrompt", () => {
  it("needs an API key", async () => {
    const saved = process.env.UNCOIL_API_KEY;
    delete process.env.UNCOIL_API_KEY;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls = mockFetch(200, PROMPT);
    try {
      await expect(new UncoilClient().getPrompt("support")).rejects.toThrow(/An Uncoil API key is required to resolve prompts/);
      expect(calls).toHaveLength(0);
    } finally {
      if (saved !== undefined) process.env.UNCOIL_API_KEY = saved;
    }
  });

  it("serves a second call inside the cache window without fetching again", async () => {
    const calls = mockFetch(200, PROMPT);
    const uncoil = client();
    expect(await uncoil.getPrompt("support", "production", { cacheTtlMs: 60_000 })).toEqual(PROMPT);
    expect(await uncoil.getPrompt("support", "production", { cacheTtlMs: 60_000 })).toEqual(PROMPT);
    expect(calls).toHaveLength(1);
    await uncoil.getPrompt("support", "staging");
    expect(calls).toHaveLength(2);
  });

  it("fetches again once the cache window has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const calls = mockFetch(200, PROMPT);
      const uncoil = client();
      await uncoil.getPrompt("support", "production", { cacheTtlMs: 1_000 });
      vi.setSystemTime(Date.now() + 1_001);
      await uncoil.getPrompt("support", "production", { cacheTtlMs: 1_000 });
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("URL-encodes the prompt name and environment", async () => {
    const calls = mockFetch(200, PROMPT);
    await client().getPrompt("support agent/v2", "eu prod&beta");
    expect(calls[0]).toBe(`${HOST}/api/prompts/support%20agent%2Fv2?environment=eu%20prod%26beta`);
  });

  it("uses the fallback when the request fails", async () => {
    mockFetch(500, { error: "Prompt store unavailable" });
    const fallback = { ...PROMPT, version: 0 };
    expect(await client().getPrompt("support", "production", { fallback })).toEqual(fallback);
  });

  it("throws the server's error text when there is no fallback", async () => {
    mockFetch(500, { error: "Prompt store unavailable" });
    await expect(client().getPrompt("support")).rejects.toThrow(/Prompt store unavailable/);
  });

  it("uses the fallback when the prompt request hangs past the timeout", async () => {
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(new DOMException("timed out", "TimeoutError")));
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      if (init.signal?.aborted) reject(init.signal.reason);
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })));
    const fallback = { ...PROMPT, version: 0 };
    expect(await client().getPrompt("support", "production", { fallback })).toEqual(fallback);
  });

  it.each([["an empty object", {}], ["nothing", null], ["another service's answer", { status: "ok" }]])("takes %s for a failure and never keeps it", async (_name, wrong) => {
    const fallback = { ...PROMPT, version: { ...PROMPT.version, content: "fallback" } };
    const uncoil = client();
    mockFetch(200, wrong);
    await expect(uncoil.getPrompt("support")).rejects.toMatchObject({ code: "prompt_failed", message: expect.stringContaining('"support"') });
    expect(await uncoil.getPrompt("support", "production", { fallback })).toEqual(fallback);
    mockFetch(200, PROMPT);
    expect(await uncoil.getPrompt("support", "production", { cacheTtlMs: 0 })).toEqual(PROMPT);
    mockFetch(200, wrong);
    expect(await uncoil.getPrompt("support", "production", { fallback })).toEqual(PROMPT);
  });
});
