import { describe, expect, it } from "vitest";
import { GATEWAY_PROVIDERS, gatewayBaseUrl, gatewaySnippet } from "./gateway-setup";
import { isGatewayProvider, upstreamUrl } from "./gateway";

const ORIGIN = "https://eu.cloud.uncoil.dev";

describe("gateway setup snippets", () => {
  it("only offers providers the gateway route accepts, and paths it forwards", () => {
    for (const provider of GATEWAY_PROVIDERS) {
      expect(isGatewayProvider(provider)).toBe(true);
      const url = new URL(gatewayBaseUrl(provider, ORIGIN));
      const [, , , name, ...rest] = url.pathname.split("/");
      expect(name).toBe(provider);
      // The SDK appends its own path after the base URL; that must resolve upstream.
      expect(upstreamUrl(provider, [...rest, provider === "openai" ? "chat" : "messages"], "")).not.toBeNull();
    }
  });

  it("puts /v1 in OpenAI's base URL but not Anthropic's, as each SDK expects", () => {
    expect(gatewayBaseUrl("openai", ORIGIN)).toBe(`${ORIGIN}/api/gateway/openai/v1`);
    expect(gatewayBaseUrl("anthropic", ORIGIN)).toBe(`${ORIGIN}/api/gateway/anthropic`);
  });

  it("sends the Uncoil key in the gateway header in every language", () => {
    for (const provider of GATEWAY_PROVIDERS) {
      for (const lang of ["ts", "py"] as const) {
        const code = gatewaySnippet(provider, lang, ORIGIN, "uncoil_sk_live_eu_abc");
        expect(code).toContain(gatewayBaseUrl(provider, ORIGIN));
        expect(code).toContain('"x-uncoil-key"');
        expect(code).toContain("uncoil_sk_live_eu_abc");
      }
    }
  });
});
