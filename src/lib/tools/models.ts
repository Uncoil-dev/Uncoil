/**
 * One shared list of model prices and limits for every free tool, so the
 * token counter, price table, context checker and rate limit calculator agree.
 *
 * Prices are US dollars per million tokens. They were read from each
 * provider's own pricing page on PRICES_CHECKED and are standard list prices
 * only: batch, priority, off-peak and regional pricing are not included.
 * Always confirm against the provider before you commit to a budget.
 *
 * The LiteLLM price list is MIT licensed. Copyright (c) 2023 Berri AI.
 * scripts/ci/price-refresh.mjs checks these prices daily.
 */

import { longPromptFactors, longPromptRates } from "../../../convex/modelPricing.ts";

export const PRICES_CHECKED = "2026-12-08";
export const PRICES_CHECKED_LABEL = "8 December 2026";
export const PRICE_SOURCE_NOTE =
  `Prices are public list prices in US dollars per million tokens, last checked on ${PRICES_CHECKED_LABEL}. Providers change them often, so confirm on the provider page before you plan a budget.`;

export type Provider = "OpenAI" | "Anthropic" | "Google" | "Meta" | "Mistral" | "DeepSeek" | "xAI";

/** How tokens are counted: a real tokenizer where one is bundled, otherwise an estimate. */
export type TokenizerFamily = "openai" | "claude" | "gemini" | "llama" | "mistral" | "deepseek" | "grok";

export type Model = {
  id: string;
  name: string;
  provider: Provider;
  family: TokenizerFamily;
  /** USD per million input tokens. */
  input: number;
  /** USD per million output tokens. */
  output: number;
  /** USD per million cached input tokens (a cache read), when the provider offers one. */
  cached?: number;
  /** Largest prompt the model accepts, in tokens. */
  context: number;
  /** Largest reply the model can write, in tokens, when published. */
  maxOutput?: number;
  /** Short note shown in tables, for example who hosts an open model. */
  note?: string;
  /** A price change the provider has announced. It replaces the prices above from that moment on, and the note no longer applies. */
  next?: { from: string; input: number; output: number; cached?: number };
};

/**
 * Google dates its changes without a time zone. The Gemini API's own day ends at midnight Pacific time, so the change starts then.
 */
const GEMINI_FLASH_2027 = { from: "2027-01-01T00:00:00-08:00", input: 1.5, output: 7.5, cached: 0.15 };

const priceTable: readonly Model[] = [
  // OpenAI
  { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", provider: "OpenAI", family: "openai", input: 8, output: 40, cached: 0.4, context: 1050000, maxOutput: 128000 },
  { id: "gpt-6.2-astra", name: "GPT-6.2 Astra", provider: "OpenAI", family: "openai", input: 8, output: 40, cached: 0.4, context: 1050000, maxOutput: 128000 },
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", provider: "OpenAI", family: "openai", input: 2, output: 10, cached: 0.1, context: 1050000, maxOutput: 128000 },
  { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", provider: "OpenAI", family: "openai", input: 1, output: 5, cached: 0.05, context: 1050000, maxOutput: 128000 },
  { id: "gpt-6.1-sol", name: "GPT-6.1 Sol", provider: "OpenAI", family: "openai", input: 2, output: 10, cached: 0.1, context: 1050000 },
  { id: "gpt-6-astra", name: "GPT-6 Astra", provider: "OpenAI", family: "openai", input: 10, output: 50, cached: 1, context: 1050000 },
  { id: "gpt-6-sol", name: "GPT-6 Sol", provider: "OpenAI", family: "openai", input: 2, output: 10, cached: 0.2, context: 1050000 },
  { id: "gpt-6-luna", name: "GPT-6 Luna", provider: "OpenAI", family: "openai", input: 0.1, output: 0.5, cached: 0.01, context: 1050000, maxOutput: 128000 },
  { id: "gpt-5.6-sol", name: "GPT-5.6 Sol", provider: "OpenAI", family: "openai", input: 5, output: 30, cached: 0.5, context: 922000, maxOutput: 128000 },
  { id: "gpt-5.6-terra", name: "GPT-5.6 Terra", provider: "OpenAI", family: "openai", input: 2, output: 12, cached: 0.2, context: 922000, maxOutput: 128000 },
  { id: "gpt-5.6-luna", name: "GPT-5.6 Luna", provider: "OpenAI", family: "openai", input: 0.2, output: 1.2, cached: 0.02, context: 922000, maxOutput: 128000 },
  { id: "gpt-5.5", name: "GPT-5.5", provider: "OpenAI", family: "openai", input: 5, output: 30, cached: 0.5, context: 1050000, maxOutput: 128000 },
  { id: "gpt-5.5-pro", name: "GPT-5.5 Pro", provider: "OpenAI", family: "openai", input: 30, output: 180, context: 1050000, maxOutput: 128000 },
  { id: "gpt-5.4-pro", name: "GPT-5.4 Pro", provider: "OpenAI", family: "openai", input: 30, output: 180, context: 1050000, maxOutput: 128000 },
  { id: "gpt-5.4", name: "GPT-5.4", provider: "OpenAI", family: "openai", input: 2.5, output: 15, cached: 0.25, context: 1050000, maxOutput: 128000 },
  { id: "gpt-5.4-mini", name: "GPT-5.4 mini", provider: "OpenAI", family: "openai", input: 0.75, output: 4.5, cached: 0.075, context: 272000, maxOutput: 128000 },
  { id: "gpt-5.4-nano", name: "GPT-5.4 nano", provider: "OpenAI", family: "openai", input: 0.2, output: 1.25, cached: 0.02, context: 272000, maxOutput: 128000 },
  { id: "gpt-5.3-codex", name: "GPT-5.3-Codex", provider: "OpenAI", family: "openai", input: 1.75, output: 14, cached: 0.175, context: 272000, maxOutput: 128000 },
  { id: "gpt-5.2", name: "GPT-5.2", provider: "OpenAI", family: "openai", input: 1.75, output: 14, cached: 0.175, context: 272000, maxOutput: 128000 },
  { id: "gpt-5.2-pro", name: "GPT-5.2 Pro", provider: "OpenAI", family: "openai", input: 21, output: 168, context: 272000, maxOutput: 128000 },
  { id: "gpt-5.1", name: "GPT-5.1", provider: "OpenAI", family: "openai", input: 1.25, output: 10, cached: 0.125, context: 272000, maxOutput: 128000 },
  { id: "gpt-5", name: "GPT-5", provider: "OpenAI", family: "openai", input: 1.25, output: 10, cached: 0.125, context: 272000, maxOutput: 128000 },
  { id: "gpt-5-mini", name: "GPT-5 mini", provider: "OpenAI", family: "openai", input: 0.25, output: 2, cached: 0.025, context: 272000, maxOutput: 128000 },
  { id: "gpt-5-nano", name: "GPT-5 nano", provider: "OpenAI", family: "openai", input: 0.05, output: 0.4, cached: 0.005, context: 272000, maxOutput: 128000 },
  { id: "gpt-4.1", name: "GPT-4.1", provider: "OpenAI", family: "openai", input: 2, output: 8, cached: 0.5, context: 1047576, maxOutput: 32768 },
  { id: "gpt-4.1-mini", name: "GPT-4.1 mini", provider: "OpenAI", family: "openai", input: 0.4, output: 1.6, cached: 0.1, context: 1047576, maxOutput: 32768 },
  { id: "gpt-4.1-nano", name: "GPT-4.1 nano", provider: "OpenAI", family: "openai", input: 0.1, output: 0.4, cached: 0.025, context: 1047576, maxOutput: 32768, note: "Retired by OpenAI" },
  { id: "gpt-4o", name: "GPT-4o", provider: "OpenAI", family: "openai", input: 2.5, output: 10, cached: 1.25, context: 128000, maxOutput: 16384 },
  { id: "gpt-4o-mini", name: "GPT-4o mini", provider: "OpenAI", family: "openai", input: 0.15, output: 0.6, cached: 0.075, context: 128000, maxOutput: 16384 },
  { id: "o3", name: "o3", provider: "OpenAI", family: "openai", input: 2, output: 8, cached: 0.5, context: 200000, maxOutput: 100000 },
  { id: "o4-mini", name: "o4-mini", provider: "OpenAI", family: "openai", input: 1.1, output: 4.4, cached: 0.275, context: 200000, maxOutput: 100000 },
  // Anthropic
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", provider: "Anthropic", family: "claude", input: 8, output: 40, cached: 0.2, context: 1000000, maxOutput: 128000 },
  { id: "claude-fable-5", name: "Claude Fable 5", provider: "Anthropic", family: "claude", input: 10, output: 50, cached: 1, context: 1000000 },
  { id: "claude-fable-5-1", name: "Claude Fable 5.1", provider: "Anthropic", family: "claude", input: 10, output: 50, cached: 0.25, context: 1000000, maxOutput: 128000 },
  { id: "claude-opus-5-6", name: "Claude Opus 5.6", provider: "Anthropic", family: "claude", input: 4, output: 20, cached: 0.2, context: 1000000, maxOutput: 128000 },
  { id: "claude-opus-5-5", name: "Claude Opus 5.5", provider: "Anthropic", family: "claude", input: 4, output: 20, cached: 0.2, context: 1000000, maxOutput: 128000 },
  { id: "claude-opus-5", name: "Claude Opus 5", provider: "Anthropic", family: "claude", input: 5, output: 25, cached: 0.5, context: 1000000 },
  { id: "claude-sonnet-5", name: "Claude Sonnet 5", provider: "Anthropic", family: "claude", input: 2, output: 10, cached: 0.2, context: 1000000 },
  { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", provider: "Anthropic", family: "claude", input: 2, output: 10, cached: 0.1, context: 1000000, maxOutput: 128000 },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", provider: "Anthropic", family: "claude", input: 2, output: 10, cached: 0.1, context: 1000000, maxOutput: 128000 },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "Anthropic", family: "claude", input: 0.1, output: 0.5, cached: 0.01, context: 1000000, maxOutput: 128000, note: "Prompts over 100K tokens cost $0.50 in, $2.50 out" },
  { id: "claude-opus-4-8", name: "Claude Opus 4.8", provider: "Anthropic", family: "claude", input: 5, output: 25, cached: 0.5, context: 1000000 },
  { id: "claude-opus-4-7", name: "Claude Opus 4.7", provider: "Anthropic", family: "claude", input: 5, output: 25, cached: 0.5, context: 1000000, maxOutput: 128000 },
  { id: "claude-opus-4-6", name: "Claude Opus 4.6", provider: "Anthropic", family: "claude", input: 5, output: 25, cached: 0.5, context: 1000000, maxOutput: 128000 },
  { id: "claude-opus-4-5", name: "Claude Opus 4.5", provider: "Anthropic", family: "claude", input: 5, output: 25, cached: 0.5, context: 200000, maxOutput: 64000, note: "Retires 22 January 2027" },
  { id: "claude-opus-4-1", name: "Claude Opus 4.1", provider: "Anthropic", family: "claude", input: 15, output: 75, cached: 1.5, context: 200000, maxOutput: 32000, note: "Retired by Anthropic" },
  { id: "claude-opus-4", name: "Claude Opus 4", provider: "Anthropic", family: "claude", input: 15, output: 75, cached: 1.5, context: 200000, maxOutput: 32000, note: "Retired by Anthropic" },
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", provider: "Anthropic", family: "claude", input: 3, output: 15, cached: 0.3, context: 1000000, maxOutput: 128000 },
  { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", provider: "Anthropic", family: "claude", input: 3, output: 15, cached: 0.3, context: 200000, maxOutput: 64000, note: "Retired by Anthropic" },
  { id: "claude-sonnet-4", name: "Claude Sonnet 4", provider: "Anthropic", family: "claude", input: 3, output: 15, cached: 0.3, context: 200000, maxOutput: 64000, note: "Retired by Anthropic" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", provider: "Anthropic", family: "claude", input: 1, output: 5, cached: 0.1, context: 200000, maxOutput: 64000 },
  // Google
  { id: "gemini-4-carbon", name: "Gemini 4 Carbon", provider: "Google", family: "gemini", input: 4, output: 20, cached: 0.2, context: 1048576 },
  { id: "gemini-4-argon", name: "Gemini 4 Argon", provider: "Google", family: "gemini", input: 4, output: 20, cached: 0.2, context: 1048576, maxOutput: 65536 },
  { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro (preview)", provider: "Google", family: "gemini", input: 2, output: 12, cached: 0.2, context: 1048576, note: "Prompts over 200K tokens cost $4 in, $18 out" },
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", provider: "Google", family: "gemini", input: 1.5, output: 9, cached: 0.15, context: 1048576, maxOutput: 65535 },
  { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", provider: "Google", family: "gemini", input: 0.75, output: 3.75, cached: 0.075, context: 1048576, maxOutput: 65536, note: "Launch price; $1.50 in, $7.50 out from 1 January 2027", next: GEMINI_FLASH_2027 },
  { id: "gemini-3.7-flash", name: "Gemini 3.7 Flash", provider: "Google", family: "gemini", input: 0.75, output: 3.75, cached: 0.075, context: 1048576, note: "Launch price; $1.50 in, $7.50 out from 1 January 2027", next: GEMINI_FLASH_2027 },
  { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash", provider: "Google", family: "gemini", input: 0.75, output: 3.75, cached: 0.075, context: 1048576, note: "Launch price; $1.50 in, $7.50 out from 1 January 2027", next: GEMINI_FLASH_2027 },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", provider: "Google", family: "gemini", input: 0.3, output: 2.5, cached: 0.03, context: 1048576 },
  { id: "gemini-3.1-flash-lite", name: "Gemini 3.1 Flash-Lite", provider: "Google", family: "gemini", input: 0.25, output: 1.5, cached: 0.025, context: 1048576, maxOutput: 65536 },
  { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", provider: "Google", family: "gemini", input: 1.25, output: 10, cached: 0.125, context: 1048576, maxOutput: 65535, note: "Prompts over 200K tokens cost more" },
  { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", provider: "Google", family: "gemini", input: 0.3, output: 2.5, cached: 0.03, context: 1048576, maxOutput: 65535 },
  { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", provider: "Google", family: "gemini", input: 0.1, output: 0.4, cached: 0.01, context: 1048576, maxOutput: 65535 },
  // Meta (open weights, priced here at DeepInfra because Meta sells no API)
  { id: "llama-4-maverick", name: "Llama 4 Maverick", provider: "Meta", family: "llama", input: 0.2, output: 0.8, context: 1048576, note: "Priced at DeepInfra" },
  { id: "llama-4-scout", name: "Llama 4 Scout", provider: "Meta", family: "llama", input: 0.1, output: 0.3, context: 327680, note: "Priced at DeepInfra" },
  { id: "llama-3.3-70b", name: "Llama 3.3 70B", provider: "Meta", family: "llama", input: 0.23, output: 0.4, context: 131072, note: "Priced at DeepInfra" },
  // Mistral
  { id: "mistral-medium", name: "Mistral Medium", provider: "Mistral", family: "mistral", input: 1.5, output: 7.5, cached: 0.15, context: 262144, maxOutput: 262144 },
  { id: "mistral-large", name: "Mistral Large", provider: "Mistral", family: "mistral", input: 0.7, output: 2.1, cached: 0.07, context: 262144, maxOutput: 262144 },
  { id: "mistral-small", name: "Mistral Small", provider: "Mistral", family: "mistral", input: 0.15, output: 0.6, cached: 0.015, context: 262144, maxOutput: 262144 },
  // DeepSeek
  { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", provider: "DeepSeek", family: "deepseek", input: 1.32, output: 3.96, cached: 0.044, context: 1000000, maxOutput: 393216, note: "Peak price; half off outside peak hours" },
  { id: "deepseek-flash", name: "DeepSeek V4.1 Flash", provider: "DeepSeek", family: "deepseek", input: 0.3, output: 1.2, cached: 0.006, context: 1000000, maxOutput: 393216, note: "Peak price; half off outside peak hours" },
  // xAI
  { id: "grok-4.7", name: "Grok 4.7", provider: "xAI", family: "grok", input: 2, output: 6, cached: 0.5, context: 500000, note: "Prompts over 200K tokens cost double" },
  { id: "grok-4.6", name: "Grok 4.6", provider: "xAI", family: "grok", input: 2, output: 6, cached: 0.5, context: 500000 },
  { id: "grok-4.5", name: "Grok 4.5", provider: "xAI", family: "grok", input: 2, output: 6, cached: 0.3, context: 500000, maxOutput: 500000 },
  { id: "grok-4.3", name: "Grok 4.3", provider: "xAI", family: "grok", input: 1.25, output: 2.5, cached: 0.2, context: 1000000, maxOutput: 1000000 },
];

/** Every model with the price that applies at that moment. */
export function modelsAt(at: number): readonly Model[] {
  return priceTable.map(({ next, ...model }) => {
    if (!next) return model;
    const { from, ...prices } = next;
    return at >= Date.parse(from) ? { ...model, ...prices, note: undefined } : { ...model, next };
  });
}

/** The prices that apply now, for the tools. Price a recorded step with listPricesAt and the step's own time. */
export const models = modelsAt(Date.now());

export const providers: readonly Provider[] = ["OpenAI", "Anthropic", "Google", "Meta", "Mistral", "DeepSeek", "xAI"];

export function getModel(id: string): Model | undefined {
  return models.find((m) => m.id === id);
}

/** Dollar cost of a number of tokens at the normal rates, such as a day's total. Cached input tokens use the cached rate when the model has one. */
export function callCost(model: Model, inputTokens: number, outputTokens: number, cachedInputTokens = 0): number {
  const input = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0);
  const output = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0);
  const cachedTokens = model.cached === undefined ? 0 : Math.min(input, Math.max(0, cachedInputTokens || 0));
  const fresh = input - cachedTokens;
  return (fresh * model.input + cachedTokens * (model.cached ?? model.input) + output * model.output) / 1e6;
}

/** Dollar cost of one call: like callCost, with the higher rate some models charge when the prompt is long. */
export function oneCallCost(model: Model, inputTokens: number, outputTokens: number, cachedInputTokens = 0): number {
  const long = longPromptFactors(longPromptRates(model.id).longPrompt, inputTokens);
  return callCost(model, inputTokens, 0, cachedInputTokens) * long.input + callCost(model, 0, outputTokens) * long.output;
}

export function formatTokens(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1e6) return `${trim(value / 1e6)}M`;
  if (value >= 1e4) return `${Math.round(value / 1e3)}K`;
  if (value >= 1e3) return `${trim(value / 1e3)}K`;
  return String(Math.round(value));
}

function trim(n: number) {
  return Number(n.toFixed(2)).toString();
}

/** Money formatting shared by every tool. Tiny amounts keep enough digits to read. */
export function money(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs === 0) return "$0";
  if (abs < 0.0001) return "<$0.0001";
  const digits = abs < 0.01 ? 5 : abs < 1 ? 4 : abs < 100 ? 2 : 0;
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Math.min(digits, 2), maximumFractionDigits: digits }).format(value);
}
