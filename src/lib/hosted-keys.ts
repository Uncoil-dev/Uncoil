import { HOSTED_AI } from "./hosted-ai.ts";
import { providerForKey } from "./openai-chat.ts";
import { isSelfHosted } from "./self-hosted.ts";

/**
 * The keys of Uncoil's own AI. A key is only handed out when its service is the one that the AI switch names (HOSTED_AI),
 * so a setting on the server can't send text to a company that nobody agreed to. A self-hosted copy uses whatever keys its owner set.
 */
const hostFor = (key: string) => (providerForKey(key) === "anthropic" ? "api.anthropic.com" : "api.openai.com");

/** The first of these settings that holds a key for the named AI. */
export function hostedKey(...settings: string[]): string | undefined {
  return settings.map((name) => process.env[name]?.trim()).find((key) => key && (isSelfHosted() || hostFor(key) === HOSTED_AI.host));
}

/** The alternate provider's key, when its address is the named AI. */
export function hostedAltKey(): string | undefined {
  const key = process.env.ASK_AI_ALT_API_KEY?.trim();
  if (!key) return undefined;
  if (isSelfHosted()) return key;
  const base = process.env.ASK_AI_ALT_BASE_URL ?? "";
  if (URL.canParse(base) && new URL(base).origin === `https://${HOSTED_AI.host}`) return key;
  console.error("The alternate AI provider is not the one named in hosted-ai.ts, so it is not used.");
  return undefined;
}
