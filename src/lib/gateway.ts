/**
 * The AI gateway: a pass-through in front of model providers. A call sent to
 * /api/gateway/<provider>/<path> is forwarded unchanged to that provider with the caller's own
 * provider key, and the call is recorded as one span in the caller's Uncoil project.
 * Provider keys are never stored: they only travel on to the provider.
 */

export const GATEWAY_PROVIDERS = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com",
} as const;

export type GatewayProvider = keyof typeof GATEWAY_PROVIDERS;

export const isGatewayProvider = (value: string): value is GatewayProvider => Object.hasOwn(GATEWAY_PROVIDERS, value);

/** Headers that belong to this hop or to Uncoil, never sent on to the provider. */
const DROP = new Set(["host", "connection", "content-length", "accept-encoding", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "cookie"]);

export function upstreamUrl(provider: GatewayProvider, path: readonly string[], search: string) {
  return `${GATEWAY_PROVIDERS[provider]}/${path.map(encodeURIComponent).join("/")}${search}`;
}

export function forwardHeaders(headers: Headers) {
  const out = new Headers();
  headers.forEach((value, name) => {
    const key = name.toLowerCase();
    if (!DROP.has(key) && !key.startsWith("x-uncoil-")) out.set(name, value);
  });
  return out;
}

export type GatewayUsage = { model: string; inputTokens: number; outputTokens: number };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Reads model and token counts from one provider JSON object (a whole reply or one stream event). */
function readEvent(event: Record<string, unknown>, usage: GatewayUsage) {
  // Anthropic stream: message_start carries the message; OpenAI Responses stream: response.completed carries the response.
  const inner = (event.message ?? event.response) as Record<string, unknown> | undefined;
  const source = inner && typeof inner === "object" ? inner : event;
  if (typeof source.model === "string" && source.model) usage.model = source.model;
  const u = (source.usage ?? event.usage) as Record<string, unknown> | undefined;
  if (!u || typeof u !== "object") return;
  const input = num(u.input_tokens) || num(u.prompt_tokens);
  const output = num(u.output_tokens) || num(u.completion_tokens);
  if (input) usage.inputTokens = input;
  if (output) usage.outputTokens = output;
}

/** Model and token counts from a provider reply, whether plain JSON or a server-sent event stream. */
export function usageFrom(text: string): GatewayUsage {
  const usage: GatewayUsage = { model: "", inputTokens: 0, outputTokens: 0 };
  const parse = (raw: string) => {
    try {
      const value = JSON.parse(raw) as unknown;
      if (value && typeof value === "object") readEvent(value as Record<string, unknown>, usage);
    } catch {
      // Not JSON: a keep-alive, "[DONE]" or a cut-off line.
    }
  };
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    parse(trimmed);
    return usage;
  }
  for (const line of text.split("\n")) {
    if (line.startsWith("data:")) parse(line.slice(5).trim());
  }
  return usage;
}

const MAX_TEXT = 32_000;
const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

/** The span one gateway call is recorded as, in the shape /api/ingest accepts. */
export function gatewaySpan(call: {
  provider: GatewayProvider;
  path: string;
  status: number;
  requestBody: string;
  responseText: string;
  startedAt: number;
  latencyMs: number;
  runId?: string | null;
  user?: string | null;
  spanId: string;
}) {
  const usage = usageFrom(call.responseText);
  let requestModel = "";
  try {
    const body = JSON.parse(call.requestBody) as { model?: unknown };
    if (typeof body.model === "string") requestModel = body.model;
  } catch {
    // A request without a JSON body, such as listing models.
  }
  const failed = call.status >= 400;
  return {
    spanId: call.spanId,
    runId: call.runId || call.spanId,
    spanType: "llm_call",
    traceName: `${call.provider} ${call.path}`,
    createdAt: new Date(call.startedAt).toISOString(),
    latencyMs: Math.max(0, Math.round(call.latencyMs)),
    modelId: usage.model || requestModel,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    input: clip(call.requestBody || `${call.provider} ${call.path}`),
    output: clip(call.responseText),
    endUserId: call.user ?? "",
    errorType: failed ? `HTTP ${call.status}` : "",
    errorMessage: failed ? clip(call.responseText).slice(0, 500) : "",
    metadata: { source: "gateway", provider: call.provider, path: call.path, status: call.status },
  };
}
