import { cacheTokensFrom, costFromTokens, findPrice, isFastMode, type ModelPrice } from "convex/modelPricing";

/** Providers the gateway forwards to. Only these fixed hosts are reachable, so the route cannot be used to fetch arbitrary URLs. */
export const GATEWAY_UPSTREAMS = {
  openai: "https://api.openai.com",
  anthropic: "https://api.anthropic.com",
} as const;
export type GatewayProvider = keyof typeof GATEWAY_UPSTREAMS;

export const GATEWAY_KEY_HEADER = "x-uncoil-key";
export const GATEWAY_USER_HEADER = "x-uncoil-user";
export const GATEWAY_SESSION_HEADER = "x-uncoil-session";

/** Longest prompt or reply text kept on a gateway span; ingest refuses bodies over 1 MB. */
export const GATEWAY_MAX_TEXT = 200_000;

// Headers that belong to this hop, to the visitor's browser session, or to Uncoil itself never reach the provider.
const DROPPED_REQUEST_HEADERS = new Set([
  "host", "connection", "content-length", "transfer-encoding", "keep-alive", "upgrade", "trailer",
  "proxy-authorization", "proxy-connection", "accept-encoding", "cookie", "x-real-ip", "forwarded",
]);
// fetch already decoded the body, so the provider's encoding and length no longer describe it.
const DROPPED_RESPONSE_HEADERS = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"]);

export function isGatewayProvider(value: string): value is GatewayProvider {
  return Object.hasOwn(GATEWAY_UPSTREAMS, value);
}

export function upstreamUrl(provider: GatewayProvider, path: string[], search: string): URL | null {
  if (path.length === 0 || path.some((part) => part === "" || part === "." || part === "..")) return null;
  return new URL(`${GATEWAY_UPSTREAMS[provider]}/${path.map(encodeURIComponent).join("/")}${search}`);
}

export function forwardRequestHeaders(headers: Headers): Headers {
  const out = new Headers();
  headers.forEach((value, name) => {
    const key = name.toLowerCase();
    if (DROPPED_REQUEST_HEADERS.has(key) || key.startsWith("x-uncoil-") || key.startsWith("x-forwarded-") || key.startsWith("cf-")) return;
    out.set(key, value);
  });
  return out;
}

export function forwardResponseHeaders(headers: Headers): Headers {
  const out = new Headers();
  headers.forEach((value, name) => {
    if (!DROPPED_RESPONSE_HEADERS.has(name.toLowerCase())) out.set(name, value);
  });
  return out;
}

/** Chat Completions streams only report token use when asked to, so the gateway asks on the caller's behalf. */
export function withStreamUsage(provider: GatewayProvider, path: string[], body: Record<string, unknown>) {
  if (provider !== "openai" || path.at(-1) !== "completions" || body.stream !== true) return body;
  const options = body.stream_options && typeof body.stream_options === "object" ? body.stream_options : {};
  return { ...body, stream_options: { ...options, include_usage: true } };
}

/** inputTokens leaves out the cached tokens, which are counted in cacheReadTokens and cacheWriteTokens. cacheWriteLongTokens is part of cacheWriteTokens. */
export type GatewayUsage = { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; cacheWriteLongTokens?: number; fast?: boolean; text: string };

export function emptyUsage(model = ""): GatewayUsage {
  return { model, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, text: "" };
}

function num(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

type Usage = Partial<Record<"prompt_tokens" | "completion_tokens" | "input_tokens" | "output_tokens" | "cache_read_input_tokens" | "cache_creation_input_tokens" | "prompt_tokens_details" | "input_tokens_details", unknown>>;
type ProviderEvent = {
  type?: unknown;
  model?: unknown;
  usage?: Usage;
  response?: { model?: unknown; usage?: Usage };
  message?: { model?: unknown; usage?: Usage };
  choices?: Array<{ delta?: { content?: unknown } }>;
  delta?: unknown;
};

/** Folds one provider event (a stream event, or a whole non-streamed reply) into the running totals. */
export function readEvent(acc: GatewayUsage, value: unknown): GatewayUsage {
  if (!value || typeof value !== "object") return acc;
  const event = value as ProviderEvent;
  const model = event.model ?? event.response?.model ?? event.message?.model;
  if (typeof model === "string" && model) acc.model = model;
  const usage = event.usage ?? event.response?.usage ?? event.message?.usage;
  if (usage && typeof usage === "object") {
    const cache = cacheTokensFrom({ usage });
    const total = num(usage.prompt_tokens) ?? num(usage.input_tokens);
    // OpenAI counts cached tokens inside the input count; Anthropic reports them apart from it.
    const inside = usage.prompt_tokens_details || usage.input_tokens_details ? cache.read + cache.write : 0;
    const input = total === undefined ? undefined : Math.max(0, total - inside);
    if (input !== undefined && (input > 0 || acc.inputTokens === 0)) acc.inputTokens = input;
    const output = num(usage.completion_tokens) ?? num(usage.output_tokens);
    if (output !== undefined) acc.outputTokens = output;
    if (cache.read > 0) acc.cacheReadTokens = cache.read;
    if (cache.write > 0) acc.cacheWriteTokens = cache.write;
    if (cache.writeLong) acc.cacheWriteLongTokens = cache.writeLong;
    if (isFastMode({ usage })) acc.fast = true;
  }
  const delta = event.choices?.[0]?.delta?.content
    ?? (event.type === "response.output_text.delta" ? event.delta : undefined)
    ?? (event.type === "content_block_delta" && event.delta && typeof event.delta === "object" ? (event.delta as { text?: unknown }).text : undefined);
  if (typeof delta === "string" && acc.text.length < GATEWAY_MAX_TEXT) acc.text += delta;
  return acc;
}

/** Reads the `data:` lines of a server-sent event stream. */
export function readSse(acc: GatewayUsage, raw: string): GatewayUsage {
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      readEvent(acc, JSON.parse(data));
    } catch {
      // A line that is not JSON carries no usage.
    }
  }
  return acc;
}

/**
 * Prices a call from the project's own model prices, or the common list when it has none.
 * A Claude price saved without cache rates still gets Anthropic's usual 0.1x for reads and 1.25x for writes.
 */
export function gatewayCostUsd(usage: GatewayUsage, projectPrices: ModelPrice[] | undefined, commonPrices: ModelPrice[]) {
  const price = findPrice(usage.model, projectPrices?.length ? projectPrices : commonPrices);
  if (!price) return 0;
  const cached = usage.model.toLowerCase().includes("claude") ? { cacheReadPerM: price.inputPerM * 0.1, cacheWritePerM: price.inputPerM * 1.25 } : {};
  const { cacheReadTokens: read, cacheWriteTokens: write, cacheWriteLongTokens: writeLong } = usage;
  return costFromTokens({ ...cached, ...price }, usage.inputTokens + read + write, usage.outputTokens, { read, write, writeLong }, true, usage.fast);
}

export function clip(text: string) {
  return text.length > GATEWAY_MAX_TEXT ? `${text.slice(0, GATEWAY_MAX_TEXT)}…[cut]` : text;
}
