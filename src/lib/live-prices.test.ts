import { afterEach, expect, it, vi } from "vitest";
import { currentListPrices, findLivePrice, readPriceList, refreshLivePrices, withLivePrice } from "./live-prices";

const row = (litellm_provider: string, input: number, output: number, more: Record<string, unknown> = {}) => ({ litellm_provider, mode: "chat", input_cost_per_token: input / 1e6, output_cost_per_token: output / 1e6, ...more });
const list = {
  "kimi-new": row("moonshot", 3, 15, { cache_read_input_token_cost: 3e-7 }),
  "gemini/gemini-9-pro": row("gemini", 2, 12, { input_cost_per_token_above_200k_tokens: 4e-6, output_cost_per_token_above_200k_tokens: 18e-6 }),
  "text-embed-new": { litellm_provider: "openai", mode: "embedding", input_cost_per_token: 2e-8 },
  "dashscope/qwen-tiers": { litellm_provider: "dashscope", mode: "chat", tiered_pricing: [
    { range: [0, 1000], input_cost_per_token: 1e-6, output_cost_per_token: 1e-6 }, { range: [1000, 2000], input_cost_per_token: 2e-6, output_cost_per_token: 2e-6 }, { range: [2000, 9000], input_cost_per_token: 5e-6, output_cost_per_token: 5e-6 },
  ] },
  "groq/openai/gpt-oss-120b": row("groq", 0.33, 0.71),
  "dashscope/qwen3-32b": row("dashscope", 1, 2),
  "eu.amazon.nova-x-v1:0": row("bedrock_converse", 1.05, 4.2),
  "ft:gpt-4o-mini-2024-07-18": row("openai", 0.3, 1.2),
  "gpt-free": row("openai", 0, 0),
  "gpt-absurd": row("openai", 5_000_000, 1),
  "gpt-new-audio": row("openai", 2, 10),
};
const prices = readPriceList(list);
const cost = (modelId: string | undefined) => { const price = findLivePrice(modelId, prices); return price && [price.inputPerM, price.outputPerM]; };

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete (globalThis as { __uncoilLivePrices?: unknown }).__uncoilLivePrices; });

it("finds a new model by its name, through a gateway, with a date and as a fine-tune", () => {
  expect(cost("Kimi-New")).toEqual([3, 15]);
  expect(cost("openrouter/moonshotai/kimi-new")).toEqual([3, 15]);
  expect(cost("gemini-9-pro-preview-05-20")).toEqual([2, 12]);
  expect(cost("text-embed-new")).toEqual([0.02, 0]);
  expect(cost("ft:gpt-4o-mini-2024-07-18:acme::abc")).toEqual([0.3, 1.2]);
  expect(cost("eu.amazon.nova-x-v1:0")).toEqual([1.05, 4.2]);
});

it("gives no price instead of a guess", () => {
  // A newer model, and another region of Bedrock.
  for (const id of ["kimi-newer", "gemini-9-pro-max", "us.moonshot.kimi-new", "us.amazon.nova-x-v1:0", "us.deepseek.kimi-new"]) expect(cost(id), id).toBeNull();
  // Open weights without a host, and a model on the caller's own machine.
  for (const id of ["qwen3-32b", "gpt-oss-120b", "ollama/kimi-new"]) expect(cost(id), id).toBeNull();
  expect(cost("groq/openai/gpt-oss-120b")).toEqual([0.33, 0.71]);
  // Zero, absurd and audio prices.
  for (const id of ["gpt-free", "gpt-absurd", "gpt-new-audio", "", undefined]) expect(cost(id), String(id)).toBeNull();
});

it("takes over a normal price change of a listed model and leaves a big jump, a dated change and an old step alone", () => {
  const now = Date.now();
  const live = readPriceList({
    "claude-sonnet-5-6": row("anthropic", 1.5, 8, { cache_read_input_token_cost: 8e-8 }),
    "claude-opus-5-6": row("anthropic", 0.4, 2),
    "gemini/gemini-3.8-flash": row("gemini", 1, 5),
  });
  const at = (time: number, pattern: string) => currentListPrices(time, live).find((price) => price.pattern === pattern);
  expect(at(now, "claude-sonnet-5-6")).toMatchObject({ inputPerM: 1.5, outputPerM: 8, cacheReadPerM: 0.08, cacheWritePerM: 1.875, cacheWriteLongPerM: 3 });
  expect(at(now - 30 * 86_400_000, "claude-sonnet-5-6")).toMatchObject({ inputPerM: 2, outputPerM: 10 });
  expect(at(now, "claude-opus-5-6")).toMatchObject({ inputPerM: 4, outputPerM: 20, fastMode: 2 });
  expect(at(now, "gemini-3.8-flash")?.inputPerM).not.toBe(1);
});

function serve(body: unknown) {
  const filler = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`openai/filler-${i}`, row("openai", 1, 1)]));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(body && { ...filler, ...(body as object) })));
}

it("prices an unpriced step, with the higher rate for one long prompt", async () => {
  serve(list);
  expect(await refreshLivePrices()).toBe(true);
  const unpriced = { costUsd: 0, source: "unpriced" as const };
  const step = { modelId: "gemini-9-pro", spanType: "llm_call", inputTokens: 1000, outputTokens: 1000 };
  expect(withLivePrice(unpriced, step)).toEqual({ costUsd: 0.014, source: "list" });
  expect(withLivePrice(unpriced, { ...step, inputTokens: 300_000, outputTokens: 0 }).costUsd).toBeCloseTo(1.2);
  expect(withLivePrice(unpriced, { ...step, modelId: "qwen-tiers", inputTokens: 1500, outputTokens: 0 }).costUsd).toBeCloseTo(0.003);
  expect(withLivePrice(unpriced, { ...step, modelId: "qwen-tiers", inputTokens: 4000, outputTokens: 0 }).costUsd).toBeCloseTo(0.02);
  expect(withLivePrice(unpriced, { ...step, modelId: "in-house-model" })).toBe(unpriced);
  expect(withLivePrice(unpriced, { ...step, metadata: { usage: { speed: "fast" } } })).toBe(unpriced);
  const reported = { costUsd: 0.5, source: "reported" as const };
  expect(withLivePrice(reported, step)).toBe(reported);
});

it("prices a step of a known host by the host's own row of the public list", async () => {
  serve({
    ...list,
    "together_ai/qwen/qwen3-32b": row("together_ai", 3, 4),
    "openrouter/moonshotai/kimi-new": row("openrouter", 5, 6),
  });
  await refreshLivePrices();
  const step = { spanType: "llm_call", inputTokens: 1_000_000, outputTokens: 0 };
  const cost = (modelId: string, provider: string) => withLivePrice({ costUsd: 0, source: "unpriced" }, { ...step, modelId, metadata: { provider } }).costUsd;
  expect(cost("openai/gpt-oss-120b", "groq")).toBeCloseTo(0.33);
  expect(cost("Qwen/Qwen3-32B", "together")).toBeCloseTo(3);
  // The host's row wins over the model maker's price, which still applies where the host has no row.
  expect(cost("moonshotai/kimi-new", "openrouter")).toBeCloseTo(5);
  expect(cost("kimi-new", "groq")).toBeCloseTo(3);
});

it("keeps the last good list when a read fails or comes back nearly empty", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  serve(list);
  await refreshLivePrices();
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  expect(await refreshLivePrices()).toBe(false);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ "kimi-new": row("moonshot", 9, 9) })));
  expect(await refreshLivePrices()).toBe(false);
  expect(findLivePrice("kimi-new")?.inputPerM).toBe(3);
});
