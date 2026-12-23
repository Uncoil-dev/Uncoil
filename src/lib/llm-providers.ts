/** Model providers a project can connect, and the checks that keep a typed address safe to call from our server. Pure. */

import { isReasoningModel } from "./openai-chat.ts";
import { isInternalHost, isPublicWildcardHost } from "./public-host.ts";

/** The model used when nobody picked one. */
export const DEFAULT_SMALL_MODEL = "gpt-6-luna";

export type ProviderPreset = { id: string; label: string; baseUrl: string; defaultModel: string; keyHint: string };

/** All of these speak the OpenAI chat format, so one code path covers them. */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", defaultModel: DEFAULT_SMALL_MODEL, keyHint: "sk-…" },
  { id: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-haiku-5-5", keyHint: "sk-ant-…" },
  { id: "google", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-3.8-flash", keyHint: "AIza…" },
  { id: "xai", label: "xAI Grok", baseUrl: "https://api.x.ai/v1", defaultModel: "grok-4.7", keyHint: "xai-…" },
  { id: "opencode", label: "OpenCode", baseUrl: "https://opencode.ai/inference/openai/v1", defaultModel: "deepseek-v4.1-flash", keyHint: "Your OpenCode key" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: `openai/${DEFAULT_SMALL_MODEL}`, keyHint: "sk-or-…" },
  { id: "custom", label: "Other (OpenAI-compatible)", baseUrl: "", defaultModel: "", keyHint: "Your key" },
];

export function presetFor(id: string) {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

/** Returns the cleaned address, or a plain-language reason it can not be used. Our server calls this address, so it must be public HTTPS. `saved` also accepts a name such as models.203.0.113.9.sslip.io, so connections made before that was refused keep working. */
export function checkBaseUrl(value: string, saved = false): { ok: true; url: string } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return { ok: false, reason: "Enter a full address, like https://api.example.com/v1." };
  }
  if (parsed.protocol !== "https:") return { ok: false, reason: "The address must start with https://." };
  if (parsed.username || parsed.password) return { ok: false, reason: "Leave the key out of the address. Paste it in the key box." };
  if (parsed.port && parsed.port !== "443") return { ok: false, reason: "Use the standard HTTPS port." };
  if (/^\[|^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname)) return { ok: false, reason: "Use a public host name, not a numeric address." };
  if (isInternalHost(parsed.hostname) && !(saved && isPublicWildcardHost(parsed.hostname))) return { ok: false, reason: "That address is not reachable from the internet, or can point inside a private network. Use your service's own public host name." };
  parsed.hash = "";
  parsed.search = "";
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}

export function lastFour(key: string) {
  return key.trim().slice(-4);
}

/** The chat completions address for an OpenAI-compatible base URL. */
export function chatUrl(baseUrl: string) {
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

/** A fixed message for a failed call on a customer's own key. The provider's own error text is not kept: it can echo parts of the key. */
export function ownKeyErrorMessage(status: number) {
  if (status === 401 || status === 403) return "The model connection's key was rejected. Check the key in Project settings.";
  if (status === 402 || status === 429) return "The model provider reported a quota or rate limit on your key.";
  return `The model provider returned an error (${status}).`;
}

/** OpenAI switches these off on January 14, 2027 and names gpt-6-luna as the replacement. We move over a day early. */
const OPENAI_SWITCH = Date.UTC(2027, 0, 13);

/** Saved models that their provider has switched off or will, what replaces them, and from when. */
const REPLACED_MODELS: Record<string, { to: string; from: number }> = {
  "claude-3-5-haiku-latest": { to: "claude-haiku-5-5", from: 0 },
  "gemini-2.0-flash": { to: "gemini-3.8-flash", from: 0 },
  ...Object.fromEntries(["gpt-4o-mini", "gpt-4o-mini-2024-07-18", "gpt-4.1-mini", "gpt-4.1-mini-2025-04-14", "gpt-4o", "gpt-4o-2024-08-06", "gpt-4o-2024-11-20", "gpt-4.1", "gpt-4.1-2025-04-14"].flatMap((model) => ["", "openai/"].map((prefix) => [`${prefix}${model}`, { to: `${prefix}gpt-6-luna`, from: OPENAI_SWITCH }]))),
};

/** The replacement a saved model gets, now or later, or null when it stays as it is. */
export function modelReplacement(model: string) {
  return REPLACED_MODELS[model] ?? null;
}

/** What someone reads beside an old model that a run would call as it is. Null while nothing is wrong with the model. */
export function switchedOffNotice(model: string, now = Date.now()) {
  const replaced = REPLACED_MODELS[model.trim()];
  if (!replaced) return null;
  if (replaced.from !== OPENAI_SWITCH) return `${model.trim()} has been switched off by its provider. Use ${replaced.to} instead.`;
  return now < Date.UTC(2027, 0, 14)
    ? `OpenAI switches off ${model.trim()} on January 14, 2027. After that this fails, so use ${replaced.to} for new experiments.`
    : `OpenAI switched off ${model.trim()} on January 14, 2027. Use ${replaced.to} instead.`;
}

/** The model to call for a saved one: its replacement once the provider has switched it off. */
export function liveModel(model: string, now?: number): string;
export function liveModel(model: string | null | undefined, now?: number): string | null;
export function liveModel(model: string | null | undefined, now = Date.now()) {
  if (!model) return null;
  const replaced = REPLACED_MODELS[model];
  return replaced && now >= replaced.from ? replaced.to : model;
}

/** The model saved with a connection. An "Other" service names its own models, so its names are never changed. */
export function connectionModel(provider: string, model: string | null | undefined) {
  return provider === "custom" ? model || null : liveModel(model);
}

/** Model for a call on a project's own connection: an OpenAI connection keeps the configured model, others use the model saved with the connection. */
export function ownConnectionModel(provider: string, connectionModel: string | null, configured: string) {
  return provider === "openai" ? liveModel(configured) : connectionModel || liveModel(configured);
}

export function isClaudeModel(model: string) {
  return /(^|[/.])claude-/i.test(model);
}

export type ChatMessage = { role: "system" | "user"; content: string };

/**
 * Request body for a chat call that may run on a customer's own model. Claude's OpenAI-format endpoint answers 400 to
 * a temperature below 1 (from Claude 4.7) and to JSON mode, and OpenAI's reasoning models refuse a custom temperature,
 * so those fields are left out for them. Those reasoning models get low effort, which keeps answers fast and cheap. Every prompt that needs JSON also asks for it in words.
 */
export function ownChatBody(model: string, messages: ChatMessage[], options: { temperature: number; json?: boolean }) {
  const claude = isClaudeModel(model);
  const reasoning = isReasoningModel(model.replace(/^openai\//, ""));
  return {
    model,
    messages,
    ...(reasoning ? { reasoning_effort: "low" } : claude ? {} : { temperature: options.temperature }),
    ...(options.json && !claude ? { response_format: { type: "json_object" } } : {}),
  };
}

/** Reads the JSON object in a model's answer, also when the model wrote text or a code fence around it. Throws when there is none. */
export function jsonAnswer(text: string | null | undefined) {
  if (!text) return {};
  const [start, end] = [text.indexOf("{"), text.lastIndexOf("}")];
  return JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text);
}
