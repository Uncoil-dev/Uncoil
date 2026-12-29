import { HOSTED_AI } from "./hosted-ai.ts";
import { providerForKey } from "./openai-chat.ts";
import { isSelfHosted } from "./self-hosted.ts";

/**
 * The keys of Uncoil's own AI. A key is only handed out when its service is the one that the AI switch names (HOSTED_AI),
 * so a setting on the server can't send text to a company that nobody agreed to. A self-hosted copy uses whatever keys its owner set.
 */
const hostFor = (key: string) => (providerForKey(key) === "anthropic" ? "api.anthropic.com" : "api.openai.com");

/** The service named in HOSTED_AI speaks the OpenAI chat format at its own address. One setting, its key, switches it on. Prices are in dollars per million tokens, with the 10% for the EU address. */
const HOSTED_SERVICE = { baseUrl: `https://${HOSTED_AI.host}/v1`, model: "mistral-small-2603", price: { inputPerM: 0.165, outputPerM: 0.66 } } as const;

const serviceKey = () => (isSelfHosted() ? undefined : process.env.MISTRAL_API_KEY?.trim() || undefined);

/** Address, model and price that go with that key. Undefined without it, and then the ASK_AI_ALT settings count. */
export const hostedService = () => (serviceKey() ? HOSTED_SERVICE : undefined);

/** The first of these settings that holds a key for the named AI. */
export function hostedKey(...settings: string[]): string | undefined {
  return settings.map((name) => process.env[name]?.trim()).find((key) => key && (isSelfHosted() || hostFor(key) === HOSTED_AI.host));
}

/** The key of the named service, or the alternate provider's key when its address is the named AI. */
export function hostedAltKey(): string | undefined {
  const named = serviceKey();
  if (named) return named;
  const key = process.env.ASK_AI_ALT_API_KEY?.trim();
  if (!key) return undefined;
  if (isSelfHosted()) return key;
  const base = process.env.ASK_AI_ALT_BASE_URL ?? "";
  if (URL.canParse(base) && new URL(base).origin === `https://${HOSTED_AI.host}`) return key;
  console.error("The alternate AI provider is not the one named in hosted-ai.ts, so it is not used.");
  return undefined;
}
