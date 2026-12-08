/** Model prices a project defines for itself, and the maths that turns tokens into dollars. Pure, so ingest and the settings page share it. */

export type ModelPrice = { pattern: string; inputPerM: number; outputPerM: number; note?: string };

export const MAX_MODEL_PRICES = 50;
export const MAX_PRICE_PER_M = 10_000;

/** Well-known list prices offered as one-click starting points. They are never applied unless the project saves them. */
export const SUGGESTED_PRICES: ModelPrice[] = [
  { pattern: "gpt-6.2-astra", inputPerM: 8, outputPerM: 40 },
  { pattern: "gpt-6.2-sol", inputPerM: 2, outputPerM: 10 },
  { pattern: "gpt-6.1-terra", inputPerM: 1, outputPerM: 5 },
  { pattern: "gpt-6.1-sol", inputPerM: 2, outputPerM: 10 },
  { pattern: "gpt-6-astra", inputPerM: 10, outputPerM: 50 },
  { pattern: "gpt-6-sol", inputPerM: 2, outputPerM: 10 },
  { pattern: "gpt-6-luna", inputPerM: 0.1, outputPerM: 0.5 },
  { pattern: "gpt-5.6-sol", inputPerM: 5, outputPerM: 30 },
  { pattern: "gpt-5.6-terra", inputPerM: 2, outputPerM: 12 },
  { pattern: "gpt-5.6-luna", inputPerM: 0.2, outputPerM: 1.2 },
  { pattern: "gpt-5.5", inputPerM: 5, outputPerM: 30 },
  { pattern: "gpt-5.4-mini", inputPerM: 0.75, outputPerM: 4.5 },
  { pattern: "gpt-5.4-nano", inputPerM: 0.2, outputPerM: 1.25 },
  { pattern: "gpt-5.4", inputPerM: 2.5, outputPerM: 15 },
  { pattern: "gpt-5-nano", inputPerM: 0.05, outputPerM: 0.4 },
  { pattern: "gpt-5-mini", inputPerM: 0.25, outputPerM: 2 },
  { pattern: "gpt-5", inputPerM: 1.25, outputPerM: 10 },
  { pattern: "gpt-4.1-nano", inputPerM: 0.1, outputPerM: 0.4 },
  { pattern: "gpt-4.1-mini", inputPerM: 0.4, outputPerM: 1.6 },
  { pattern: "gpt-4.1", inputPerM: 2, outputPerM: 8 },
  { pattern: "gpt-4o-mini", inputPerM: 0.15, outputPerM: 0.6 },
  { pattern: "gpt-4o", inputPerM: 2.5, outputPerM: 10 },
  { pattern: "claude-fable-5-2", inputPerM: 8, outputPerM: 40 },
  { pattern: "claude-fable-5", inputPerM: 10, outputPerM: 50 },
  { pattern: "claude-opus-5-5", inputPerM: 4, outputPerM: 20 },
  { pattern: "claude-opus-5", inputPerM: 5, outputPerM: 25 },
  { pattern: "claude-sonnet-5", inputPerM: 2, outputPerM: 10 },
  { pattern: "claude-haiku-5-5", inputPerM: 0.1, outputPerM: 0.5, note: "Prompts over 100K tokens cost $0.50 in, $2.50 out" },
  { pattern: "claude-opus-4-8", inputPerM: 5, outputPerM: 25 },
  { pattern: "claude-opus-4-7", inputPerM: 5, outputPerM: 25 },
  { pattern: "claude-sonnet-4-6", inputPerM: 3, outputPerM: 15 },
  { pattern: "claude-haiku-4-5", inputPerM: 1, outputPerM: 5 },
  { pattern: "gemini-4-carbon", inputPerM: 4, outputPerM: 20 },
  { pattern: "gemini-4-argon", inputPerM: 4, outputPerM: 20 },
  { pattern: "gemini-3.8-flash", inputPerM: 0.75, outputPerM: 3.75, note: "Launch price until 31 December 2026" },
  { pattern: "gemini-3.5-flash-lite", inputPerM: 0.3, outputPerM: 2.5 },
  { pattern: "gemini-2.5-flash-lite", inputPerM: 0.1, outputPerM: 0.4 },
];

/** Reads a price typed into a text field. A blank field is NaN (so the list check flags it) instead of Number("")'s silent 0, which would save the model as free. */
export function parsePriceInput(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? Number.NaN : Number(trimmed);
}

/** Returns a plain-language problem with a price list, or null when it can be saved. */
export function checkPrices(prices: ModelPrice[]): string | null {
  if (prices.length > MAX_MODEL_PRICES) return `A project can define at most ${MAX_MODEL_PRICES} model prices.`;
  const seen = new Set<string>();
  for (const price of prices) {
    const pattern = price.pattern.trim();
    if (!pattern) return "Every price needs a model name.";
    if (pattern.length > 120) return "A model name can be at most 120 characters.";
    const key = pattern.toLowerCase();
    if (seen.has(key)) return `"${pattern}" is in the list twice.`;
    seen.add(key);
    for (const value of [price.inputPerM, price.outputPerM]) {
      if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE_PER_M) return `Prices must be between 0 and ${MAX_PRICE_PER_M.toLocaleString("en-US")} dollars per million tokens.`;
    }
    if ((price.note?.length ?? 0) > 200) return "A note can be at most 200 characters.";
  }
  return null;
}

/** Bedrock ids lead with an optional inference-profile region and a vendor, e.g. "eu.anthropic." or "meta.". */
const BEDROCK_PREFIX = /^(?:(?:us-gov|us|eu|apac|au|ca|jp|global)\.)?(?:anthropic|meta|amazon|mistral|cohere|ai21|deepseek|openai|qwen|writer)\./;

/**
 * The longest saved name that the model id starts with wins, so "gpt-4o-mini" beats "gpt-4o".
 * Gateway ids such as "openai/gpt-4o" or "azure/openai/gpt-4o" also match a price saved for the bare model name, and so do
 * Bedrock ids such as "us.anthropic.claude-3-5-sonnet-20241022-v2:0" (region and vendor prefixes dropped).
 */
export function findPrice(modelId: string | undefined, prices: ModelPrice[] | undefined): ModelPrice | null {
  const id = modelId?.trim().toLowerCase();
  if (!id || !prices?.length) return null;
  const candidates = [id];
  for (let slash = id.indexOf("/"); slash !== -1; slash = id.indexOf("/", slash + 1)) {
    const rest = id.slice(slash + 1);
    if (rest) candidates.push(rest);
  }
  for (const candidate of [...candidates]) {
    const bare = candidate.replace(BEDROCK_PREFIX, "");
    if (bare !== candidate && bare) candidates.push(bare);
  }
  let best: ModelPrice | null = null;
  for (const price of prices) {
    const pattern = price.pattern.trim().toLowerCase();
    if (!pattern || (best && pattern.length <= best.pattern.trim().length)) continue;
    if (candidates.some((candidate) => candidate.startsWith(pattern))) best = price;
  }
  return best;
}

export function costFromTokens(price: ModelPrice, inputTokens: number, outputTokens: number) {
  const input = Number.isFinite(inputTokens) && inputTokens > 0 ? inputTokens : 0;
  const output = Number.isFinite(outputTokens) && outputTokens > 0 ? outputTokens : 0;
  return (input * price.inputPerM + output * price.outputPerM) / 1_000_000;
}

/**
 * The cost to store for a step. A positive cost the SDK reported always wins; the project's own prices only fill the gap
 * when the step has none (or zero) and has token counts.
 */
export function resolveCostUsd(reported: number | undefined, modelId: string | undefined, inputTokens: number, outputTokens: number, prices: ModelPrice[] | undefined) {
  if (typeof reported === "number" && Number.isFinite(reported) && reported > 0) return reported;
  const fallback = typeof reported === "number" && Number.isFinite(reported) && reported > 0 ? reported : 0;
  if (!(inputTokens > 0 || outputTokens > 0)) return fallback;
  const price = findPrice(modelId, prices);
  return price ? costFromTokens(price, inputTokens, outputTokens) : fallback;
}
