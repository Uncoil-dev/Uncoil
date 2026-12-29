import { buildOpenAiBody, DEFAULT_OPENAI_MODEL } from "./openai-chat.ts";
import { HIGHEST_LIST_PRICE, listPrice, type AiCall, type TokenPrice } from "./ai-cost.ts";
import { hostedService } from "./hosted-keys.ts";
import { openAiUsage, streamUsage, traceOperation, tracedProviderCall, type AttemptRole, type Usage } from "./llm-trace.ts";

export type LlmFailure = "daily" | "quota" | "rate" | "auth" | "error";
export type LlmAttempt = { text: string; failure?: LlmFailure; status?: number };
/** Some OpenAI-compatible services put errors in a list instead of one `error`. */
type ProviderErrors = Array<{ message?: string }>;
type Attempt = { role: AttemptRole; attempt: number };
const FIRST: Attempt = { role: "first", attempt: 1 };
const PROVIDER_NAME = { openai: "openai", alt: "openai-compatible" } as const;
type Prompt = { system: string; user: string; temperature?: number; maxOutputTokens: number; timeoutMs?: number };

/** Server logs only: what the provider said, trimmed, so "429" is never a mystery again. */
function logFailure(label: string, provider: string, status: number, message: string) {
  console.error(`${label} provider error:`, provider, status, status === 401 || status === 403 ? "(key rejected)" : message.slice(0, 200));
}

function classify(status: number, message: string): LlmFailure {
  if (status === 429 && /daily free allocation/i.test(message)) return "daily";
  if (status === 402) return "quota";
  if (status === 429) return /quota|billing|credit/i.test(message) ? "quota" : "rate";
  if (status === 401 || status === 403) return "auth";
  return "error";
}

const ALT_HEADERS = { "user-agent": "Uncoil/1.0 (+https://www.uncoil.dev)" };

/** OpenAI-compatible chat call, shared by OpenAI and the alternate provider. */
function callChat(provider: "openai" | "alt", url: string, label: string, apiKey: string, model: string, prompt: Prompt, attempt: Attempt = FIRST): Promise<LlmAttempt> {
  return tracedProviderCall<LlmAttempt>({ provider: PROVIDER_NAME[provider], model, operation: label, ...attempt }, async () => {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}`, ...(provider === "alt" ? ALT_HEADERS : {}) },
      body: JSON.stringify(buildOpenAiBody(model, [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }], { temperature: prompt.temperature, maxOutputTokens: prompt.maxOutputTokens })),
      signal: AbortSignal.timeout(prompt.timeoutMs ?? 20_000),
    });
    const data = await response.json().catch(() => ({})) as { choices?: Array<{ message?: { content?: string | null } }>; error?: { message?: string }; errors?: ProviderErrors };
    if (!response.ok) {
      const message = data.error?.message ?? data.errors?.[0]?.message ?? "";
      logFailure(label, provider, response.status, message);
      const failure = classify(response.status, message);
      return { value: { text: "", failure, status: response.status }, usage: openAiUsage(data), status: response.status, failure };
    }
    const text = data.choices?.[0]?.message?.content?.trim() ?? "";
    return { value: { text }, usage: openAiUsage(data), status: response.status, failure: text ? undefined : "empty" };
  } catch (error) {
    console.error(`${label} request failed:`, provider, error instanceof Error ? error.name : "unknown");
    return { value: { text: "", failure: "error" }, usage: null, failure: requestFailure(error) };
  }
  });
}

/** Names a thrown request error for the trace: a timeout, a cancelled request or a network problem. */
function requestFailure(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  return name === "TimeoutError" ? "timeout" : name === "AbortError" ? "cancelled" : "network";
}

export function callOpenAi(label: string, apiKey: string, model: string | undefined, prompt: Prompt, attempt: Attempt = FIRST) {
  return traceOperation(label, () => callChat("openai", "https://api.openai.com/v1/chat/completions", label, apiKey, model || DEFAULT_OPENAI_MODEL, prompt, attempt));
}

/** The alternate provider is an OpenAI-compatible service set by env (base URL, key, model). A model is sent only if it is listed in ASK_AI_ALT_MODELS_ALLOWED. */
export function isAllowedModel(model: string, allowed = process.env.ASK_AI_ALT_MODELS_ALLOWED ?? "") {
  return allowed.split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean).includes(model);
}

export function altTarget(label: string, model: string | undefined): { url: string; baseUrl: string; model: string } | null {
  const service = hostedService();
  if (service) return { url: `${service.baseUrl}/chat/completions`, baseUrl: service.baseUrl, model: service.model };
  const baseUrl = (process.env.ASK_AI_ALT_BASE_URL ?? "").replace(/\/+$/, "");
  const chosen = (model ?? "").trim().toLowerCase();
  if (!baseUrl.startsWith("https://") || !chosen || !isAllowedModel(chosen)) {
    console.error(`${label} alternate provider skipped: missing address, or model not on the allowed list:`, chosen || "(none)");
    return null;
  }
  return { url: `${baseUrl}/chat/completions`, baseUrl, model: chosen };
}

export function callAlt(label: string, apiKey: string, model: string | undefined, prompt: Prompt): Promise<LlmAttempt> {
  return traceOperation(label, async () => {
    const target = altTarget(label, model);
    if (!target) return { text: "", failure: "error" as const };
    const first = await callChat("alt", target.url, label, apiKey, target.model, prompt);
    return shouldRetry(first) ? callChat("alt", target.url, label, apiKey, target.model, prompt, { role: "retry", attempt: 2 }) : first;
  });
}

/** One quick retry for a blip: an empty answer, a network error or a 5xx. Never for rate limits, credit or a rejected key. */
export function shouldRetry(attempt: LlmAttempt) {
  if (attempt.text) return false;
  if (!attempt.failure) return true;
  return attempt.failure === "error" && (attempt.status === undefined || attempt.status >= 500);
}

/** Pulls the text pieces out of an OpenAI-style event stream ("data: {...}" lines). Reasoning pieces are ignored. */
export function sseTextPieces(buffer: string): { pieces: string[]; rest: string } {
  const { events, rest } = sseEvents(buffer);
  return { pieces: events.flatMap((event) => { const piece = textPiece(event); return piece ? [piece] : []; }), rest };
}

/** The parsed JSON events of an event stream ("data: {...}" lines), plus the unfinished last line. */
export function sseEvents(buffer: string): { events: unknown[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: unknown[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      events.push(JSON.parse(payload));
    } catch {
      // A broken line is skipped; the next one carries on.
    }
  }
  return { events, rest };
}

function textPiece(event: unknown) {
  return (event as { choices?: Array<{ delta?: { content?: string | null } }> } | null)?.choices?.[0]?.delta?.content || "";
}

/** Same call as callChat, but hands each piece of the answer to onText as it arrives. */
function streamChat(provider: "openai" | "alt", url: string, label: string, apiKey: string, model: string, prompt: Prompt, onText: (piece: string) => void, attempt: Attempt = FIRST): Promise<LlmAttempt> {
  return tracedProviderCall<LlmAttempt>({ provider: PROVIDER_NAME[provider], model, operation: label, streaming: true, ...attempt }, async () => {
  let usage: Usage = {};
  let finished = false;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}`, ...(provider === "alt" ? ALT_HEADERS : {}) },
      // OpenAI sends usage on the last chunk only when asked. The alternate provider is not asked, so an unknown option cannot break it; its usage is read if it sends some.
      body: JSON.stringify({ ...buildOpenAiBody(model, [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }], { temperature: prompt.temperature, maxOutputTokens: prompt.maxOutputTokens }), stream: true, ...(provider === "openai" ? { stream_options: { include_usage: true } } : {}) }),
      signal: AbortSignal.timeout(prompt.timeoutMs ?? 20_000),
    });
    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => ({})) as { error?: { message?: string }; errors?: ProviderErrors };
      const message = data.error?.message ?? data.errors?.[0]?.message ?? "";
      logFailure(label, provider, response.status, message);
      const failure = classify(response.status, message);
      return { value: { text: "", failure, status: response.status }, usage: null, status: response.status, failure };
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    const take = (event: unknown) => {
      usage = streamUsage(usage, event);
      finished ||= Boolean((event as { choices?: Array<{ finish_reason?: string | null }> } | null)?.choices?.[0]?.finish_reason);
      const piece = textPiece(event);
      if (piece) { text += piece; onText(piece); }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = sseEvents(buffer);
      buffer = parsed.rest;
      for (const event of parsed.events) take(event);
    }
    for (const event of sseEvents(`${buffer}\n`).events) take(event);
    return { value: { text: text.trim() }, usage, status: response.status, cutShort: !finished, failure: text.trim() ? undefined : "empty" };
  } catch (error) {
    console.error(`${label} stream failed:`, provider, error instanceof Error ? error.name : "unknown");
    return { value: { text: "", failure: "error" }, usage, cutShort: true, failure: requestFailure(error) };
  }
  });
}

/** ASK_AI_ALT_PRICE_PER_M is the alternate provider's price as "input,output" in dollars per million tokens, for example "0.6,2.2", or "0,0" when calls are not billed one by one. */
function altPrice(): TokenPrice | undefined {
  const parts = (process.env.ASK_AI_ALT_PRICE_PER_M ?? "").split(",").map((part) => (part.trim() ? Number(part) : Number.NaN));
  return parts.length === 2 && parts.every((part) => Number.isFinite(part) && part >= 0) ? { inputPerM: parts[0], outputPerM: parts[1] } : undefined;
}

/** Every request the fallback chain can make for a prompt, for `startAi`: two to the alternate provider, one to OpenAI. A model without a known price counts as the dearest one. */
export function chainCalls(keys: { alt?: string; openai?: string }, models: { alt?: string; openai?: string }, prompt: Prompt): AiCall[] {
  const call = (model: string, price: TokenPrice | undefined): AiCall => ({ model, input: [prompt.system, prompt.user], maxOutputTokens: prompt.maxOutputTokens, price: price ?? listPrice(model) ?? HIGHEST_LIST_PRICE });
  const service = hostedService();
  const alt = service ? call(service.model, service.price) : call((models.alt ?? "").trim().toLowerCase(), altPrice());
  return [...(keys.alt ? [alt, alt] : []), ...(keys.openai ? [call(models.openai || DEFAULT_OPENAI_MODEL, undefined)] : [])];
}

/** Like completeWithFallback, but the answer arrives piece by piece through onText. Once text has started, it is not retried elsewhere. */
export function streamWithFallback(label: string, keys: { alt?: string; openai?: string }, models: { alt?: string; openai?: string }, prompt: Prompt, onText: (piece: string) => void) {
  return traceOperation(label, () => streamChain(label, keys, models, prompt, onText), { streaming: true });
}

async function streamChain(label: string, keys: { alt?: string; openai?: string }, models: { alt?: string; openai?: string }, prompt: Prompt, onText: (piece: string) => void) {
  const failures: LlmFailure[] = [];
  if (keys.alt) {
    const target = altTarget(label, models.alt);
    let first: LlmAttempt = { text: "", failure: "error" };
    if (target) {
      let sent = false;
      const track = (piece: string) => { sent = true; onText(piece); };
      first = await streamChat("alt", target.url, label, keys.alt, target.model, prompt, track);
      if (!sent && shouldRetry(first)) first = await streamChat("alt", target.url, label, keys.alt, target.model, prompt, track, { role: "retry", attempt: 2 });
    }
    if (first.text) return { text: first.text, provider: "alt" as const, failures };
    failures.push(first.failure ?? "error");
  }
  if (keys.openai) {
    const first = await streamChat("openai", "https://api.openai.com/v1/chat/completions", label, keys.openai, models.openai || DEFAULT_OPENAI_MODEL, prompt, onText, keys.alt ? { role: "fallback", attempt: 1 } : FIRST);
    if (first.text) return { text: first.text, provider: "openai" as const, failures };
    failures.push(first.failure ?? "error");
  }
  return { text: "", provider: null, failures };
}

/** The alternate provider first when its key is set, then OpenAI; each is skipped when missing, busy, out of credit or empty. */
export function completeWithFallback(label: string, keys: { alt?: string; openai?: string }, models: { alt?: string; openai?: string }, prompt: Prompt) {
  return traceOperation(label, () => completeChain(label, keys, models, prompt));
}

async function completeChain(label: string, keys: { alt?: string; openai?: string }, models: { alt?: string; openai?: string }, prompt: Prompt) {
  const failures: LlmFailure[] = [];
  if (keys.alt) {
    const first = await callAlt(label, keys.alt, models.alt, prompt);
    if (first.text) return { text: first.text, provider: "alt" as const, failures };
    failures.push(first.failure ?? "error");
  }
  if (keys.openai) {
    const first = await callOpenAi(label, keys.openai, models.openai, prompt, keys.alt ? { role: "fallback", attempt: 1 } : FIRST);
    if (first.text) return { text: first.text, provider: "openai" as const, failures };
    failures.push(first.failure ?? "error");
  }
  return { text: "", provider: null, failures };
}
