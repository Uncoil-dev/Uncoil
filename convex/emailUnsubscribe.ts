/** Signed, no-login unsubscribe links for emails. The token is `scope:id` plus an HMAC over it. */

export type UnsubscribeScope = "weekly" | "setup" | "alerts";

const SCOPES: readonly string[] = ["weekly", "setup", "alerts"];

function secret() {
  const value = process.env.UNCOIL_API_KEY_HASH_SECRET ?? process.env.TRACIFY_API_KEY_HASH_SECRET;
  if (!value) throw new Error("UNCOIL_API_KEY_HASH_SECRET is not set");
  return value;
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sign(payload: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  // The prefix keeps these signatures from ever matching an API key hash.
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`email-unsubscribe:${payload}`));
  return toBase64Url(new Uint8Array(signature));
}

export async function createUnsubscribeToken(scope: UnsubscribeScope, id: string) {
  const payload = `${scope}:${id}`;
  return `${toBase64Url(new TextEncoder().encode(payload))}.${await sign(payload)}`;
}

/** Returns the scope and id when the signature matches, otherwise null. */
export async function verifyUnsubscribeToken(token: string): Promise<{ scope: UnsubscribeScope; id: string } | null> {
  const [encoded, signature, ...rest] = token.split(".");
  if (!encoded || !signature || rest.length > 0) return null;
  let payload: string;
  try {
    payload = new TextDecoder().decode(Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
  const expected = await sign(payload);
  if (expected.length !== signature.length) return null;
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) diff |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  if (diff !== 0) return null;
  const split = payload.indexOf(":");
  const scope = payload.slice(0, split);
  if (split < 1 || !SCOPES.includes(scope)) return null;
  return { scope: scope as UnsubscribeScope, id: payload.slice(split + 1) };
}

export function unsubscribeUrl(convexSiteUrl: string | undefined, token: string) {
  return `${(convexSiteUrl ?? "https://api.uncoil.dev").replace(/\/+$/, "")}/email/unsubscribe?t=${encodeURIComponent(token)}`;
}
