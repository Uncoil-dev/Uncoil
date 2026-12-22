/** Model providers a project can connect, and the checks that keep a typed address safe to call from our server. Pure. */

import { isReasoningModel } from "./openai-chat.ts";

export type ProviderPreset = { id: string; label: string; baseUrl: string; defaultModel: string; keyHint: string };

/** All of these speak the OpenAI chat format, so one code path covers them. */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini", keyHint: "sk-…" },
  { id: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-haiku-5-5", keyHint: "sk-ant-…" },
  { id: "google", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-3.8-flash", keyHint: "AIza…" },
  { id: "xai", label: "xAI Grok", baseUrl: "https://api.x.ai/v1", defaultModel: "grok-4.7", keyHint: "xai-…" },
  { id: "opencode", label: "OpenCode", baseUrl: "https://opencode.ai/inference/openai/v1", defaultModel: "deepseek-v4.1-flash", keyHint: "Your OpenCode key" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-4o-mini", keyHint: "sk-or-…" },
  { id: "custom", label: "Other (OpenAI-compatible)", baseUrl: "", defaultModel: "", keyHint: "Your key" },
];

export function presetFor(id: string) {
  return PROVIDER_PRESETS.find((preset) => preset.id === id);
}

const PRIVATE_V4 = [/^10\./, /^127\./, /^0\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** Returns the cleaned address, or a plain-language reason it can not be used. Our server calls this address, so it must be public HTTPS. */
export function checkBaseUrl(value: string): { ok: true; url: string } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return { ok: false, reason: "Enter a full address, like https://api.example.com/v1." };
  }
  if (parsed.protocol !== "https:") return { ok: false, reason: "The address must start with https://." };
  if (parsed.username || parsed.password) return { ok: false, reason: "Leave the key out of the address. Paste it in the key box." };
  if (parsed.port && parsed.port !== "443") return { ok: false, reason: "Use the standard HTTPS port." };
  const host = parsed.hostname.toLowerCase();
  const bare = host.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".") && !bare.includes(":")) return { ok: false, reason: "That address is not reachable from the internet." };
  if (bare.includes(":") || PRIVATE_V4.some((pattern) => pattern.test(bare))) return { ok: false, reason: "Use a public host name, not a private or numeric address." };
  if (/^\d+\.\d+\.\d+\.\d+$/.test(bare)) return { ok: false, reason: "Use a host name, not a numeric address." };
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

/** Models we used to fill in for a new connection that their provider has since switched off, with what replaces them. */
const REPLACED_MODELS: Record<string, string> = { "claude-3-5-haiku-latest": "claude-haiku-5-5", "gemini-2.0-flash": "gemini-3.8-flash" };

/** The model saved with a connection, or its replacement when the provider has switched it off. */
export function liveModel(model: string | null | undefined) {
  return model ? REPLACED_MODELS[model] ?? model : null;
}

/** Model for a call on a project's own connection: an OpenAI connection keeps the configured model, others use the model saved with the connection. */
export function ownConnectionModel(provider: string, connectionModel: string | null, configured: string) {
  return provider === "openai" ? configured : connectionModel || configured;
}

export function isClaudeModel(model: string) {
  return /(^|[/.])claude-/i.test(model);
}

type ChatMessage = { role: "system" | "user"; content: string };

/**
 * Request body for a chat call that may run on a customer's own model. Claude's OpenAI-format endpoint answers 400 to
 * a temperature below 1 (from Claude 4.7) and to JSON mode, and OpenAI's reasoning models refuse a custom temperature,
 * so those fields are left out for them. Every prompt that needs JSON also asks for it in words.
 */
export function ownChatBody(model: string, messages: ChatMessage[], options: { temperature: number; json?: boolean }) {
  const claude = isClaudeModel(model);
  return {
    model,
    messages,
    ...(claude || isReasoningModel(model.replace(/^openai\//, "")) ? {} : { temperature: options.temperature }),
    ...(options.json && !claude ? { response_format: { type: "json_object" } } : {}),
  };
}

/** Reads the JSON object in a model's answer, also when the model wrote text or a code fence around it. Throws when there is none. */
export function jsonAnswer(text: string | null | undefined) {
  if (!text) return {};
  const [start, end] = [text.indexOf("{"), text.lastIndexOf("}")];
  return JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text);
}
