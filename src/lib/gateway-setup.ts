// Copy-paste snippets for the AI gateway: one base URL and one header, no SDK. The URLs and header names
// match the gateway route (src/app/(frontend)/api/gateway) and its docs page.

import { GATEWAY_KEY_HEADER } from "./gateway";

export const GATEWAY_PROVIDERS = ["openai", "anthropic"] as const;
export type GatewayProviderId = (typeof GATEWAY_PROVIDERS)[number];
export type GatewayLang = "ts" | "py";

export const GATEWAY_PROVIDER_LABELS: Record<GatewayProviderId, string> = { openai: "OpenAI", anthropic: "Anthropic" };

/** The base URL a provider's SDK is pointed at. OpenAI's SDK expects the /v1 part in it; Anthropic's adds its own. */
export function gatewayBaseUrl(provider: GatewayProviderId, origin: string) {
  return `${origin}/api/gateway/${provider}${provider === "openai" ? "/v1" : ""}`;
}

/** The snippet for one provider and language. `key` is shown as written, so pass a placeholder or a masked key to keep it safe to display. */
export function gatewaySnippet(provider: GatewayProviderId, lang: GatewayLang, origin: string, key: string) {
  const baseUrl = gatewayBaseUrl(provider, origin);
  if (lang === "ts") {
    const [pkg, cls] = provider === "openai" ? ["openai", "OpenAI"] : ["@anthropic-ai/sdk", "Anthropic"];
    return `import ${cls} from "${pkg}";

const client = new ${cls}({
  baseURL: "${baseUrl}", // the one line that changes
  defaultHeaders: { "${GATEWAY_KEY_HEADER}": "${key}" },
});`;
  }
  const cls = provider === "openai" ? "OpenAI" : "Anthropic";
  return `from ${provider} import ${cls}

client = ${cls}(
    base_url="${baseUrl}",  # the one line that changes
    default_headers={"${GATEWAY_KEY_HEADER}": "${key}"},
)`;
}
