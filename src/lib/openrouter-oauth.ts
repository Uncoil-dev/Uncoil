/** OpenRouter sign-in helpers. Pure apart from fetch, which callers may swap in tests. */
/**
 * OpenRouter's official sign-in (OAuth with PKCE). The person approves on openrouter.ai and we get back a
 * key that bills their own OpenRouter credits, so no password or subscription login passes through us.
 */
export const OPENROUTER_AUTH_URL = "https://openrouter.ai/auth";
export const OPENROUTER_KEY_URL = "https://openrouter.ai/api/v1/auth/keys";

function base64Url(bytes: Uint8Array) {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** The S256 code challenge for a verifier (RFC 7636). */
export async function pkceChallenge(verifier: string) {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export function openRouterAuthUrl(callbackUrl: string, challenge: string, state: string) {
  const url = new URL(OPENROUTER_AUTH_URL);
  url.searchParams.set("callback_url", callbackUrl);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", state);
  url.searchParams.set("key_label", "Uncoil AI checks");
  return url.toString();
}

/** Swaps the one-time code for the person's key. Returns null when OpenRouter refuses or answers oddly. */
export async function exchangeOpenRouterCode(code: string, verifier: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const response = await fetcher(OPENROUTER_KEY_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!response?.ok) return null;
  const body = await response.json().catch(() => null) as { key?: unknown } | null;
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  return key && key.length <= 500 ? key : null;
}
