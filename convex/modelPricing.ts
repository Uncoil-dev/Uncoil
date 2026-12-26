/** Model prices a project defines for itself, and the maths that turns tokens into dollars. Pure, so ingest and the settings page share it. */

/** Some models cost more when one call's prompt is over a size. The whole call is then charged at these multiples of the normal rates. */
export type LongPrompt = { over: number; input: number; output: number };

/**
 * Prices in US dollars per million tokens. Cache prices are optional: without one, cached input tokens cost the normal input
 * price. cacheWriteLongPerM is for writes kept longer than the default (12 hours at OpenAI, 1 hour at Anthropic); without it
 * they cost the normal cache write price. longPrompt and fastMode (what a call in fast mode multiplies every rate by) are set
 * only on the built-in list prices: a price a project saved is one rate for every call.
 */
export type ModelPrice = { pattern: string; inputPerM: number; outputPerM: number; cacheReadPerM?: number; cacheWritePerM?: number; cacheWriteLongPerM?: number; longPrompt?: LongPrompt; fastMode?: number; note?: string };

/**
 * Input tokens a provider served from (read) or wrote to (write) its prompt cache. Both are part of the step's input tokens.
 * writeLong is the part of write that was kept for the longer lifetime, when the provider says so.
 */
export type CacheTokens = { read: number; write: number; writeLong?: number };

/**
 * Cache write prices the providers publish as a multiple of the input price: Claude 1.25x (5 minutes) and 2x (1 hour),
 * OpenAI 1.25x (30 minutes) and 2.5x (12 hours) from GPT-5.6 on. Other models have no separate cache write price.
 */
export function cacheWritePrices(model: string, inputPerM: number): Pick<ModelPrice, "cacheWritePerM" | "cacheWriteLongPerM"> {
  if (model.startsWith("claude-")) return { cacheWritePerM: inputPerM * 1.25, cacheWriteLongPerM: inputPerM * 2 };
  if (/^gpt-(?:5\.[6-9]|[6-9])/.test(model)) return { cacheWritePerM: inputPerM * 1.25, cacheWriteLongPerM: inputPerM * 2.5 };
  return {};
}

/**
 * Long prompt rates the providers publish. The size counts every prompt token, cached ones included, and the higher rate
 * covers the whole call: input, cache reads, cache writes and output. xAI's starts at 200,000 tokens, the others above their limit.
 */
export function longPromptRates(model: string): Pick<ModelPrice, "longPrompt"> {
  if (model === "claude-haiku-5-5") return { longPrompt: { over: 100_000, input: 5, output: 5 } };
  if (/^gpt-(?:6(?:\.\d)?-(?:astra|sol|terra|luna)|5\.6(?:-(?:sol|terra|luna|cyber))?|5\.5(?:-pro)?|5\.4(?:-pro)?)$/.test(model)) return { longPrompt: { over: 272_000, input: 2, output: 1.5 } };
  if (model === "gemini-3.1-pro-preview" || model === "gemini-2.5-pro") return { longPrompt: { over: 200_000, input: 2, output: 1.5 } };
  if (/^grok-4\.[3567]$/.test(model)) return { longPrompt: { over: 199_999, input: 2, output: 2 } };
  return {};
}

/** Claude models with a published fast mode price. It is twice every normal rate, cached tokens included. */
export function fastModeRates(model: string): Pick<ModelPrice, "fastMode"> {
  return /^claude-(?:(?:fable|mythos)-5-2|opus-5(?:-[56])?)$/.test(model) ? { fastMode: 2 } : {};
}

/** Whether Anthropic ran the call in fast mode. Its usage says so, and the SDKs and the Claude Code plugin keep it in metadata.usage. */
export function isFastMode(metadata: unknown): boolean {
  return pick(metadata, "usage", "speed") === "fast";
}

/** What to multiply the normal input and output rates by for one call with a prompt of this many tokens. */
export function longPromptFactors(longPrompt: LongPrompt | undefined, promptTokens: number): { input: number; output: number } {
  return longPrompt && promptTokens > longPrompt.over ? longPrompt : { input: 1, output: 1 };
}

/**
 * Some steps add up the tokens of several model calls, so only the steps of a single call can get a long prompt rate.
 * The Codex integrations send a whole turn as one model step, Mastra sends every step of a generation as one, and a row of an
 * imported usage CSV can be a whole day. OpenTelemetry steps name their operation, which tells an agent or a generation from
 * a call. A run's closing step counts as one call when it carries that call's own usage.
 */
export function isOneModelCall({ spanType, tags, metadata }: { spanType?: string; tags?: string[]; metadata?: unknown }): boolean {
  if (tags?.includes("codex") || pick(metadata, "provider") === "mastra" || pick(metadata, "source") === "usage-csv") return false;
  const aiSdkOperation = pick(metadata, "ai.operationId");
  if (aiSdkOperation) return /\.do(?:Generate|Stream)$/.test(String(aiSdkOperation));
  const operation = pick(metadata, "gen_ai.operation.name");
  if (operation) return ["chat", "text_completion", "generate_content"].includes(String(operation));
  const type = pick(metadata, "otelSpanType") ?? spanType;
  return type === "llm_call" || type === "error" || pick(metadata, "usage") !== undefined;
}

export const MAX_MODEL_PRICES = 100;
export const MAX_PRICE_PER_M = 10_000;

/** Well-known list prices offered as one-click starting points. They are never applied unless the project saves them. */
export const SUGGESTED_PRICES: ModelPrice[] = [
  { pattern: "gpt-6.3-astra", inputPerM: 8, outputPerM: 40, cacheReadPerM: 0.4 },
  { pattern: "gpt-6.2-astra", inputPerM: 8, outputPerM: 40, cacheReadPerM: 0.4 },
  { pattern: "gpt-6.2-sol", inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1 },
  { pattern: "gpt-6.1-terra", inputPerM: 1, outputPerM: 5, cacheReadPerM: 0.05 },
  { pattern: "gpt-6.1-sol", inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1 },
  { pattern: "gpt-6-astra", inputPerM: 10, outputPerM: 50, cacheReadPerM: 1 },
  { pattern: "gpt-6-sol", inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.2 },
  { pattern: "gpt-6-luna", inputPerM: 0.1, outputPerM: 0.5, cacheReadPerM: 0.01 },
  { pattern: "gpt-5.6-sol", inputPerM: 5, outputPerM: 30, cacheReadPerM: 0.5 },
  { pattern: "gpt-5.6", inputPerM: 5, outputPerM: 30, cacheReadPerM: 0.5, note: "OpenAI runs this name on GPT-5.6 Sol" },
  { pattern: "gpt-5.6-cyber", inputPerM: 12.5, outputPerM: 75, cacheReadPerM: 1.25 },
  { pattern: "gpt-5.6-terra", inputPerM: 2, outputPerM: 12, cacheReadPerM: 0.2 },
  { pattern: "gpt-5.6-luna", inputPerM: 0.2, outputPerM: 1.2, cacheReadPerM: 0.02 },
  { pattern: "gpt-5.5", inputPerM: 5, outputPerM: 30, cacheReadPerM: 0.5 },
  { pattern: "gpt-5.5-pro", inputPerM: 30, outputPerM: 180 },
  { pattern: "gpt-5.4-pro", inputPerM: 30, outputPerM: 180 },
  { pattern: "gpt-5.4-mini", inputPerM: 0.75, outputPerM: 4.5, cacheReadPerM: 0.075 },
  { pattern: "gpt-5.4-nano", inputPerM: 0.2, outputPerM: 1.25, cacheReadPerM: 0.02 },
  { pattern: "gpt-5.4", inputPerM: 2.5, outputPerM: 15, cacheReadPerM: 0.25 },
  { pattern: "gpt-5.3-codex", inputPerM: 1.75, outputPerM: 14, cacheReadPerM: 0.175 },
  { pattern: "gpt-5.3-chat-latest", inputPerM: 1.75, outputPerM: 14, cacheReadPerM: 0.175 },
  { pattern: "gpt-5.2-pro", inputPerM: 21, outputPerM: 168 },
  { pattern: "gpt-5.2", inputPerM: 1.75, outputPerM: 14, cacheReadPerM: 0.175 },
  { pattern: "gpt-5.1", inputPerM: 1.25, outputPerM: 10, cacheReadPerM: 0.125 },
  { pattern: "gpt-5.1-codex-mini", inputPerM: 0.25, outputPerM: 2, cacheReadPerM: 0.025 },
  { pattern: "gpt-5-nano", inputPerM: 0.05, outputPerM: 0.4, cacheReadPerM: 0.005 },
  { pattern: "gpt-5-mini", inputPerM: 0.25, outputPerM: 2, cacheReadPerM: 0.025 },
  { pattern: "gpt-5", inputPerM: 1.25, outputPerM: 10, cacheReadPerM: 0.125 },
  { pattern: "gpt-5-pro", inputPerM: 15, outputPerM: 120 },
  { pattern: "gpt-4.1-nano", inputPerM: 0.1, outputPerM: 0.4, cacheReadPerM: 0.025 },
  { pattern: "gpt-4.1-mini", inputPerM: 0.4, outputPerM: 1.6, cacheReadPerM: 0.1 },
  { pattern: "gpt-4.1", inputPerM: 2, outputPerM: 8, cacheReadPerM: 0.5 },
  { pattern: "gpt-4o-mini", inputPerM: 0.15, outputPerM: 0.6, cacheReadPerM: 0.075 },
  { pattern: "gpt-4o", inputPerM: 2.5, outputPerM: 10, cacheReadPerM: 1.25 },
  { pattern: "claude-fable-5-2", inputPerM: 8, outputPerM: 40, cacheReadPerM: 0.2 },
  { pattern: "claude-fable-5", inputPerM: 10, outputPerM: 50, cacheReadPerM: 1 },
  { pattern: "claude-fable-5-1", inputPerM: 10, outputPerM: 50, cacheReadPerM: 0.25 },
  { pattern: "claude-opus-5-6", inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2 },
  { pattern: "claude-opus-5-5", inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2 },
  { pattern: "claude-opus-5", inputPerM: 5, outputPerM: 25, cacheReadPerM: 0.5 },
  { pattern: "claude-sonnet-5", inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.2 },
  { pattern: "claude-sonnet-5-5", inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1 },
  { pattern: "claude-sonnet-5-6", inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1 },
  { pattern: "claude-haiku-5-5", inputPerM: 0.1, outputPerM: 0.5, cacheReadPerM: 0.01, note: "Prompts over 100K tokens cost $0.50 in, $2.50 out" },
  { pattern: "claude-opus-4-8", inputPerM: 5, outputPerM: 25, cacheReadPerM: 0.5 },
  { pattern: "claude-opus-4-7", inputPerM: 5, outputPerM: 25, cacheReadPerM: 0.5 },
  { pattern: "claude-opus-4-6", inputPerM: 5, outputPerM: 25, cacheReadPerM: 0.5 },
  { pattern: "claude-opus-4-5", inputPerM: 5, outputPerM: 25, cacheReadPerM: 0.5 },
  { pattern: "claude-sonnet-4-6", inputPerM: 3, outputPerM: 15, cacheReadPerM: 0.3 },
  { pattern: "claude-sonnet-4-5", inputPerM: 3, outputPerM: 15, cacheReadPerM: 0.3 },
  { pattern: "claude-haiku-4-5", inputPerM: 1, outputPerM: 5, cacheReadPerM: 0.1 },
  { pattern: "gemini-4-carbon", inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2 },
  { pattern: "gemini-4-argon", inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2 },
  { pattern: "gemini-3.8-flash", inputPerM: 0.75, outputPerM: 3.75, cacheReadPerM: 0.075, note: "Launch price until 31 December 2026" },
  { pattern: "gemini-3.5-flash-lite", inputPerM: 0.3, outputPerM: 2.5, cacheReadPerM: 0.03 },
  { pattern: "gemini-2.5-flash-lite", inputPerM: 0.1, outputPerM: 0.4, cacheReadPerM: 0.01 },
].map((price) => ({ ...price, ...cacheWritePrices(price.pattern, price.inputPerM), ...longPromptRates(price.pattern), ...fastModeRates(price.pattern) }));

/** Announced changes to the suggested prices. Google gives no time zone, so the change starts when the Gemini API's day does: midnight Pacific. */
const SUGGESTED_CHANGES = [{ pattern: "gemini-3.8-flash", from: Date.parse("2027-01-01T00:00:00-08:00"), inputPerM: 1.5, outputPerM: 7.5, cacheReadPerM: 0.15 }];

/** The suggested prices that apply at that moment. */
export function suggestedPricesAt(at: number): ModelPrice[] {
  return SUGGESTED_PRICES.map((price) => {
    const change = SUGGESTED_CHANGES.find((item) => item.pattern === price.pattern && at >= item.from);
    return change ? { pattern: price.pattern, inputPerM: change.inputPerM, outputPerM: change.outputPerM, cacheReadPerM: change.cacheReadPerM } : price;
  });
}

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
    const cachePrices = [price.cacheReadPerM, price.cacheWritePerM, price.cacheWriteLongPerM].filter((value) => value !== undefined);
    for (const value of [price.inputPerM, price.outputPerM, ...cachePrices]) {
      if (!Number.isFinite(value) || value < 0 || value > MAX_PRICE_PER_M) return `Prices must be between 0 and ${MAX_PRICE_PER_M.toLocaleString("en-US")} dollars per million tokens.`;
    }
    if ((price.note?.length ?? 0) > 200) return "A note can be at most 200 characters.";
  }
  return null;
}

/** Bedrock ids lead with an optional inference-profile region and a vendor, e.g. "eu.anthropic." or "meta.". */
const BEDROCK_PREFIX = /^(?:(?:us-gov|us|eu|apac|au|ca|in|jp|global)\.)?(?:anthropic|meta|amazon|mistral|cohere|ai21|deepseek|openai|qwen|writer)\./;

/**
 * The longest saved name that the model id starts with wins, so "gpt-4o-mini" beats "gpt-4o".
 * Gateway ids such as "openai/gpt-4o" or "azure/openai/gpt-4o" also match a price saved for the bare model name, and so do
 * Bedrock ids such as "us.anthropic.claude-3-5-sonnet-20241022-v2:0" (region and vendor prefixes dropped).
 */
export function findPrice(modelId: string | undefined, prices: ModelPrice[] | undefined): ModelPrice | null {
  if (!prices?.length) return null;
  const candidates = idCandidates(modelId);
  let best: ModelPrice | null = null;
  let bestLength = 0;
  let bestAt = 0;
  for (const price of prices) {
    const pattern = price.pattern.trim().toLowerCase();
    if (!pattern) continue;
    // Candidates run from the id as written to its rewrites, so between equally long names the earlier match wins.
    const at = candidates.findIndex((candidate) => candidate.startsWith(pattern));
    if (at === -1 || pattern.length < bestLength || (pattern.length === bestLength && at >= bestAt)) continue;
    best = price;
    bestLength = pattern.length;
    bestAt = at;
  }
  return best;
}

/** The model id, lower-cased, plus the same id with gateway path segments and Bedrock region/vendor prefixes dropped. */
export function idCandidates(modelId: string | undefined): string[] {
  const id = modelId?.trim().toLowerCase();
  if (!id) return [];
  const candidates = [id];
  for (let slash = id.indexOf("/"); slash !== -1; slash = id.indexOf("/", slash + 1)) {
    const rest = id.slice(slash + 1);
    if (rest) candidates.push(rest);
  }
  for (const candidate of [...candidates]) {
    const bare = candidate.replace(BEDROCK_PREFIX, "");
    if (bare !== candidate && bare) candidates.push(bare);
  }
  // Gateways such as OpenRouter write Claude versions with a dot ("claude-haiku-4.5") where Anthropic uses a dash.
  for (const candidate of [...candidates]) {
    const dashed = candidate.replace(/^(claude-(?:[a-z]+-)?\d+)\.(\d+)/, "$1-$2");
    if (dashed !== candidate) candidates.push(dashed);
  }
  return candidates;
}

/** What may follow a list-price model name: full release dates, Bedrock versions, "-latest" and "-preview" tags. A short tag such as "-2411" often names another model generation, so it never matches. */
export const VERSION_TAIL = /^(?:[-@](?:\d{4}-\d{2}-\d{2}|\d{8}|v\d+(?::\d+)?|latest|preview(?:-\d{2}-\d{2})?))+$/;

/** AWS charges the provider's list price on global Bedrock ids and 10% more when a call stays in one region or geography. */
const BEDROCK_REGIONAL_FACTOR = 1.1;

/** Claude models older than 4.5 have one Bedrock price everywhere. */
const BEDROCK_ONE_PRICE = /^claude-(?:opus-4(?:-1)?|sonnet-4)$/;

/**
 * What a listed model costs when it is called through Amazon Bedrock; other ids keep the list price. Checked for Claude and
 * OpenAI models against the AWS price list on 22 December 2026. GovCloud and other vendors have their own rates, which are
 * not listed here, so they get no price.
 */
function bedrockPrice(modelId: string | undefined, price: ModelPrice): ModelPrice | null {
  const bedrockId = idCandidates(modelId).find((candidate) => BEDROCK_PREFIX.test(candidate));
  // GovCloud can also be named in front of the model: "bedrock/us-gov-west-1/..." or "arn:aws-us-gov:bedrock:...".
  if (bedrockId && /\bus-gov\b/i.test(modelId ?? "")) return null;
  if (!bedrockId || bedrockId.startsWith("global.")) return price;
  if (!/^(?:[a-z]+\.)?(?:anthropic|openai)\./.test(bedrockId)) return null;
  if (BEDROCK_ONE_PRICE.test(price.pattern)) return price;
  const regional = (perM: number) => Number((perM * BEDROCK_REGIONAL_FACTOR).toPrecision(12));
  return {
    ...price,
    inputPerM: regional(price.inputPerM),
    outputPerM: regional(price.outputPerM),
    ...(price.cacheReadPerM === undefined ? {} : { cacheReadPerM: regional(price.cacheReadPerM) }),
    ...(price.cacheWritePerM === undefined ? {} : { cacheWritePerM: regional(price.cacheWritePerM) }),
    ...(price.cacheWriteLongPerM === undefined ? {} : { cacheWriteLongPerM: regional(price.cacheWriteLongPerM) }),
  };
}

/**
 * Finds a public list price for a model. Stricter than findPrice: the id must be the listed name, optionally followed by a
 * date or version tag, so "gpt-4o-2024-08-06" is priced as "gpt-4o" but a newer model such as "gpt-5.6-luna" is never
 * priced as an older "gpt-5". An unknown model gets no price rather than a guess. Bedrock ids get the price AWS charges.
 */
export function findListPrice(modelId: string | undefined, prices: ModelPrice[]): ModelPrice | null {
  let best: ModelPrice | null = null;
  for (const candidate of idCandidates(modelId)) {
    for (const price of prices) {
      const pattern = price.pattern.toLowerCase();
      if (best && pattern.length <= best.pattern.length) continue;
      if (candidate === pattern || (candidate.startsWith(pattern) && VERSION_TAIL.test(candidate.slice(pattern.length)))) best = price;
    }
  }
  return best && bedrockPrice(modelId, best);
}

const count = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Cached input tokens are priced at the cache rates and the rest at the input rate. Most sources count cached tokens inside
 * inputTokens; when the cache counts are larger than inputTokens, the source counted them apart, so they are added on top.
 * oneCall says the tokens belong to a single model call. Only then can the long prompt rate apply: tokens added up over
 * several calls say nothing about the size of any one prompt. fast says the call ran in fast mode.
 */
export function costFromTokens(price: ModelPrice, inputTokens: number, outputTokens: number, cache?: CacheTokens, oneCall = false, fast = false) {
  const output = count(outputTokens);
  const read = count(cache?.read);
  const write = count(cache?.write);
  const writeLong = Math.min(write, count(cache?.writeLong));
  const writePerM = price.cacheWritePerM ?? price.inputPerM;
  const reported = count(inputTokens);
  const input = read + write > reported ? reported + read + write : reported;
  const long = longPromptFactors(oneCall ? price.longPrompt : undefined, input);
  const inputCost = (input - read - write) * price.inputPerM + read * (price.cacheReadPerM ?? price.inputPerM) + (write - writeLong) * writePerM + writeLong * (price.cacheWriteLongPerM ?? writePerM);
  return ((inputCost * long.input + output * price.outputPerM * long.output) * (fast ? price.fastMode ?? 1 : 1)) / 1_000_000;
}

const pick = (source: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), source);

/**
 * Reads cache token counts from step metadata: the OpenTelemetry fields ingest saves (cacheReadTokens, cacheWriteTokens), or
 * the provider usage object the SDKs keep under metadata.usage (Anthropic, OpenAI chat and responses, Gemini, and the
 * input_token_details shape the LangChain and AI SDK integrations use).
 */
export function cacheTokensFrom(metadata: unknown): CacheTokens {
  const usage = pick(metadata, "usage");
  const first = (...values: unknown[]) => count(values.find((value) => count(value) > 0));
  // LangChain sets cache_creation to 0 when Claude splits its writes by lifetime, and reports only the split.
  const splitLong = count(pick(usage, "input_token_details", "ephemeral_1h_input_tokens"));
  const splitWrites = count(pick(usage, "input_token_details", "ephemeral_5m_input_tokens")) + splitLong;
  const writeLong = first(
    splitLong, pick(usage, "cache_creation", "ephemeral_1h_input_tokens"), pick(usage, "input_tokens_details", "cache_write_tokens_details", "ttl_12h_tokens"),
  );
  return {
    read: first(
      pick(metadata, "cacheReadTokens"), pick(usage, "cache_read_input_tokens"), pick(usage, "prompt_tokens_details", "cached_tokens"),
      pick(usage, "input_tokens_details", "cached_tokens"), pick(usage, "input_token_details", "cache_read"),
      pick(usage, "cached_content_token_count"), pick(usage, "cachedContentTokenCount"),
    ),
    write: first(
      pick(metadata, "cacheWriteTokens"), pick(usage, "cache_creation_input_tokens"), pick(usage, "input_token_details", "cache_creation"),
      pick(usage, "input_token_details", "cache_write"), pick(usage, "prompt_tokens_details", "cache_write_tokens"),
      pick(usage, "input_tokens_details", "cache_write_tokens"), splitWrites,
    ),
    ...(writeLong ? { writeLong } : {}),
  };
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

/** Where a stored cost came from: sent by the caller, the project's own prices, public list prices, or nothing known. */
export type CostSource = "reported" | "project" | "list" | "none" | "unpriced";
// "unpriced" is a step with token counts and no known price for its model, or with a reported cost that is not a usable
// number (NaN, infinite, negative); its 0 is unknown, not free.

/**
 * Like resolveCostUsd, and also says where the cost came from. Order: a positive reported cost, a zero the caller marked
 * as known (costKnown, e.g. a local model), the project's own prices, then public list prices, then 0.
 * Set oneCall when the tokens belong to a single model call, so a long prompt gets the provider's higher rate. Set fast for a
 * call in fast mode: a listed model without a fast mode price has no known price then.
 */
export function resolveCost(
  reported: number | undefined,
  modelId: string | undefined,
  inputTokens: number,
  outputTokens: number,
  projectPrices: ModelPrice[] | undefined,
  listPrices: ModelPrice[],
  reportedKnown = false,
  cache?: CacheTokens,
  oneCall = false,
  fast = false,
): { costUsd: number; source: CostSource } {
  if (typeof reported === "number" && Number.isFinite(reported) && reported > 0) return { costUsd: reported, source: "reported" };
  if (reportedKnown && reported === 0) return { costUsd: 0, source: "reported" };
  const unusable = reported !== undefined && !(Number.isFinite(reported) && reported >= 0);
  if (!(inputTokens > 0 || outputTokens > 0)) return { costUsd: 0, source: unusable ? "unpriced" : "none" };
  const own = findPrice(modelId, projectPrices);
  if (own) return { costUsd: costFromTokens(own, inputTokens, outputTokens, cache, oneCall), source: "project" };
  const list = findListPrice(modelId, listPrices);
  if (list && (!fast || list.fastMode)) return { costUsd: costFromTokens(list, inputTokens, outputTokens, cache, oneCall, fast), source: "list" };
  return { costUsd: 0, source: "unpriced" };
}

/** Metadata to store with a priced step: only ingest may mark a cost as list-priced or unknown, so a mark the sender put there is dropped. */
export function withCostSource<T extends Record<string, unknown>>(metadata: T, source: CostSource): Record<string, unknown> {
  const kept = Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== "costSource"));
  if (source === "list") return { ...kept, costSource: "list" };
  return source === "unpriced" ? { ...kept, costSource: "none" } : kept;
}
