import { cacheTokensFrom, cacheWritePrices, costFromTokens, idCandidates, isFastMode, isOneModelCall, VERSION_TAIL, type CostSource, type ModelPrice } from "../../convex/modelPricing.ts";
import { listPricesAt } from "./list-prices.ts";
import { modelsAt } from "./tools/models.ts";

/**
 * Keeps prices current without a release. The cloud app reads the public LiteLLM price list (MIT licence, Copyright (c) 2023
 * Berri AI) when it starts and every few hours after that. A model that is not in our own list (tools/models.ts) gets its
 * price from there. For a model that is, a normal price change is taken over, and a big jump is ignored until someone checks it.
 */
const SOURCE_URL = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";
const REFRESH_MS = 6 * 60 * 60_000;
const RETRY_MS = 10 * 60_000;
/** The full list has thousands of rows. A much shorter one is a broken download. */
const MIN_MODELS = 1_000;
const MAX_PRICE_PER_M = 1_000;
/** A listed price that moved by more than this factor is more likely a mistake in the public list than a price change. */
const MAX_CHANGE = 2;
/** Today's prices say nothing about a step from an older import. */
const RECENT_MS = 2 * 24 * 60 * 60_000;
/** Models with a dated change in our own list follow that date. */
const DATED = new Set(modelsAt(0).filter((model) => model.next).map((model) => model.id));

/** tiers: the prices for a call whose prompt is over a size, smallest first, for models with several price steps. */
type LivePrice = ModelPrice & { tiers?: { over: number; price: ModelPrice }[] };
type LivePrices = Map<string, LivePrice>;
/** Next.js bundles instrumentation and routes apart, so the list they share lives on globalThis. */
const shared = globalThis as typeof globalThis & { __uncoilLivePrices?: LivePrices };

const TOKEN_MODES = new Set(["chat", "responses", "completion", "embedding", "rerank"]);
/** Providers whose own API names a model without a host in front, so the bare name is their price. */
const FIRST_PARTY = new Set(["openai", "anthropic", "gemini", "xai", "mistral", "deepseek", "cohere", "cohere_chat", "moonshot", "zai", "minimax", "dashscope", "voyage", "jina_ai"]);
/** Open weights that people often run themselves under the same name: a size such as "-32b", or an early DeepSeek. Priced only with a host in front. */
const OPEN_WEIGHTS = /^(?!ministral-).*[-_]\d+(?:\.\d+)?b(?:$|[-_:])|^deepseek-(?:r1|v3|coder)/;
/** Audio, image and search models cost more than their text tokens, so a price from tokens alone would be too low. */
const MORE_THAN_TOKENS = /audio|tts|realtime|voxtral|image|deep-research|search-(?:preview|api)|sonar/;
/** Servers people run themselves. The same model name at a provider says nothing about their cost. */
const OWN_HARDWARE = /^(?:ollama|ollama_chat|vllm|hosted_vllm|lm_studio|lmstudio|llamafile|local|localhost)\//;
/** Hosts the SDK names in metadata.provider that have their own rows in the public list, with the list's prefix for each. */
const HOSTS = new Map([["groq", "groq"], ["mistral", "mistral"], ["together", "together_ai"], ["openrouter", "openrouter"]]);
const BEDROCK_ID = /(?:^|\/)(?:(?:us-gov|us|eu|apac|au|ca|in|jp|global)\.)?(?:anthropic|meta|amazon|mistral|cohere|ai21|deepseek|openai|qwen|writer)\./;

function rowPrice(pattern: string, row: Record<string, unknown>): ModelPrice | null {
  const perM = (key: string) => (typeof row[key] === "number" ? Number(((row[key] as number) * 1e6).toPrecision(12)) : undefined);
  const usable = (value: number | undefined): value is number => value !== undefined && value >= 0 && value <= MAX_PRICE_PER_M;
  const inputPerM = perM("input_cost_per_token");
  const noOutput = row.mode === "embedding" || row.mode === "rerank";
  const outputPerM = perM("output_cost_per_token") ?? (noOutput ? 0 : undefined);
  if (!usable(inputPerM) || inputPerM === 0 || !usable(outputPerM) || (outputPerM === 0 && !noOutput)) return null;

  const optional = (key: string) => { const value = perM(key); return usable(value) && value > 0 ? value : undefined; };
  const cacheReadPerM = optional("cache_read_input_token_cost");
  const cacheWritePerM = optional("cache_creation_input_token_cost");
  const cacheWriteLongPerM = optional("cache_creation_input_token_cost_above_1hr") ?? optional("cache_creation_input_token_cost_above_12hr");
  const sizes = Object.keys(row).flatMap((key) => /^input_cost_per_token_above_(\d+)k_tokens$/.exec(key)?.[1] ?? []).map(Number);
  const over = sizes.length > 0 ? Math.min(...sizes) : 0;
  const longInput = optional(`input_cost_per_token_above_${over}k_tokens`);
  const longOutput = optional(`output_cost_per_token_above_${over}k_tokens`) ?? outputPerM;
  return {
    pattern, inputPerM, outputPerM,
    ...(cacheReadPerM === undefined ? {} : { cacheReadPerM }),
    ...(cacheWritePerM === undefined ? {} : { cacheWritePerM }),
    ...(cacheWriteLongPerM === undefined ? {} : { cacheWriteLongPerM }),
    ...(longInput === undefined ? {} : { longPrompt: { over: over * 1000, input: longInput / inputPerM, output: outputPerM ? longOutput / outputPerM : 1 } }),
  };
}

/** Some models list a price per prompt size, as rows that each start where the one before ends. */
function tieredPrice(pattern: string, row: Record<string, unknown>): LivePrice | null {
  const steps = (row.tiered_pricing as Record<string, unknown>[]).map((step) => ({ over: Number((step?.range as unknown[] | undefined)?.[0]), price: rowPrice(pattern, { ...step, mode: row.mode }) }));
  if (steps.some((step) => !step.price || !Number.isFinite(step.over)) || steps[0]?.over !== 0) return null;
  const [first, ...tiers] = steps as { over: number; price: ModelPrice }[];
  return { ...first.price, tiers };
}

/** Pure: the priced models of the public list by lower-cased name. */
export function readPriceList(list: unknown): LivePrices {
  const prices: LivePrices = new Map();
  if (!list || typeof list !== "object") return prices;
  for (const [key, row] of Object.entries(list as Record<string, Record<string, unknown> | null>)) {
    const name = key.toLowerCase();
    if (!row || typeof row !== "object" || !TOKEN_MODES.has(String(row.mode)) || MORE_THAN_TOKENS.test(name)) continue;
    const price = Array.isArray(row.tiered_pricing) ? tieredPrice(name, row) : rowPrice(name, row);
    if (!price) continue;
    const provider = String(row.litellm_provider);
    const bare = name.slice(name.lastIndexOf("/") + 1);
    const firstParty = FIRST_PARTY.has(provider);
    if (name.includes("/")) prices.set(name, price);
    // "gemini/gemini-x" is the provider's own price for "gemini-x". A bare row of the list wins over one made here.
    if (firstParty && !OPEN_WEIGHTS.test(bare) && (name === bare || (!prices.has(bare) && name.split("/").length === 2))) prices.set(bare, { ...price, pattern: bare });
    else if (name === bare && (provider.startsWith("bedrock") || provider.startsWith("vertex_ai")) && !prices.has(name) && (BEDROCK_ID.test(name) || !OPEN_WEIGHTS.test(name))) prices.set(name, price);
  }
  return prices;
}

/** The exact name first, then the same name without its date or version tag, so a newer model never gets an older one's price. */
export function findLivePrice(modelId: string | undefined, prices: LivePrices | undefined = shared.__uncoilLivePrices): LivePrice | null {
  if (!prices || !modelId || OWN_HARDWARE.test(modelId.trim().toLowerCase())) return null;
  const candidates = idCandidates(modelId);
  // AWS sets its own prices, so a Bedrock id is never priced as the provider's model of the same name.
  const names = candidates.some((name) => BEDROCK_ID.test(name)) ? candidates.filter((name) => BEDROCK_ID.test(name)) : candidates;
  for (const candidate of names) {
    // A fine-tuned OpenAI model is "ft:base-model:organisation:name:id" and is priced by its base model.
    const name = candidate.replace(/^(ft:[^:]+):.*$/, "$1");
    const exact = prices.get(name);
    if (exact) return exact;
    for (let at = name.search(/[-@]/); at !== -1; ) {
      const base = VERSION_TAIL.test(name.slice(at)) ? prices.get(name.slice(0, at)) : undefined;
      if (base) return base;
      const next = name.slice(at + 1).search(/[-@]/);
      at = next === -1 ? -1 : at + 1 + next;
    }
  }
  return null;
}

/**
 * Our own list at the time of a step, with the prices the public list has today for a recent one. The long prompt and fast
 * mode rules stay ours: they are multiples of the price.
 */
export function currentListPrices(at: string | number, live: LivePrices | undefined = shared.__uncoilLivePrices): ModelPrice[] {
  const own = listPricesAt(at);
  const time = typeof at === "number" ? at : Date.parse(at);
  if (!live || !(time > Date.now() - RECENT_MS)) return own;
  return own.map((price) => {
    // Mistral moves a short name such as "mistral-small" to its newest model, which the public list prices under "-latest".
    const now = live.get(`${price.pattern}-latest`) ?? live.get(price.pattern);
    if (!now || DATED.has(price.pattern)) return price;
    const pairs = [[price.inputPerM, now.inputPerM], [price.outputPerM, now.outputPerM], ...(price.cacheReadPerM && now.cacheReadPerM ? [[price.cacheReadPerM, now.cacheReadPerM]] : [])];
    if (pairs.some(([was, is]) => is > was * MAX_CHANGE || is < was / MAX_CHANGE)) return price;
    const write = cacheWritePrices(price.pattern, now.inputPerM);
    return {
      ...price, inputPerM: now.inputPerM, outputPerM: now.outputPerM,
      ...(now.cacheReadPerM === undefined ? {} : { cacheReadPerM: now.cacheReadPerM }),
      ...(write.cacheWritePerM === undefined && now.cacheWritePerM !== undefined ? { cacheWritePerM: now.cacheWritePerM } : write),
    };
  });
}

type Step = { modelId?: string; inputTokens: number; outputTokens: number; spanType?: string; tags?: string[]; metadata?: unknown };

/** Fills in a cost that our own list and the project's prices could not. Fast mode has its own rates, which the public list does not give. */
export function withLivePrice(cost: { costUsd: number; source: CostSource }, step: Step): { costUsd: number; source: CostSource } {
  if (cost.source !== "unpriced" || !(step.inputTokens > 0 || step.outputTokens > 0) || isFastMode(step.metadata)) return cost;
  // A host sets its own price, so its row comes first. The prefixed name still falls back to the model's other names.
  const host = HOSTS.get(String((step.metadata as { provider?: unknown } | undefined)?.provider));
  const found = findLivePrice(host && step.modelId ? `${host}/${step.modelId}` : step.modelId);
  if (!found) return cost;
  const oneCall = isOneModelCall(step);
  const price = (oneCall && found.tiers?.findLast((tier) => step.inputTokens > tier.over)?.price) || found;
  return { costUsd: costFromTokens(price, step.inputTokens, step.outputTokens, cacheTokensFrom(step.metadata), oneCall), source: "list" };
}

/** Reads the list once. Whatever goes wrong, the prices read before stay in use. */
export async function refreshLivePrices(): Promise<boolean> {
  try {
    const response = await fetch(SOURCE_URL, { cache: "no-store", signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const prices = readPriceList(await response.json());
    if (prices.size < MIN_MODELS) throw new Error(`only ${prices.size} usable models`);
    shared.__uncoilLivePrices = prices;
    return true;
  } catch (error) {
    console.warn("[live-prices] could not read the public price list:", error instanceof Error ? error.message : error);
    return false;
  }
}

/** Reads the list now and every few hours while the server runs, and sooner after a failed read. */
export async function keepLivePricesFresh(): Promise<void> {
  const ok = await refreshLivePrices();
  setTimeout(() => void keepLivePricesFresh(), ok ? REFRESH_MS : RETRY_MS).unref?.();
}
