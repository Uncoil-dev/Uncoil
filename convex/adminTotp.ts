// Authenticator-app codes (TOTP, RFC 6238, SHA-1, 6 digits, 30 s) for the admin two-step check.
// Written here instead of pulling in a library: it is a few lines over Web Crypto, and the test
// checks it against the RFC's own examples.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array) {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string) {
  const clean = text.toUpperCase().replace(/[\s=]/g, "");
  const out: number[] = [];
  let bits = 0, value = 0;
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("Bad setup key");
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

export async function totpAt(secret: Uint8Array, unixSeconds: number, digits = 6) {
  const counter = Math.floor(unixSeconds / 30);
  const message = new Uint8Array(8);
  new DataView(message.buffer).setUint32(4, counter >>> 0);
  new DataView(message.buffer).setUint32(0, Math.floor(counter / 2 ** 32));
  const key = await crypto.subtle.importKey("raw", new Uint8Array(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const offset = mac[mac.length - 1] & 15;
  const code = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(code % 10 ** digits).padStart(digits, "0");
}

/** True when the code matches now, or one 30-second step either side (phone clocks drift). */
export async function verifyTotp(secret: Uint8Array, code: string, nowMs: number) {
  if (!/^\d{6}$/.test(code)) return false;
  const now = Math.floor(nowMs / 1000);
  for (const step of [-30, 0, 30]) if ((await totpAt(secret, now + step)) === code) return true;
  return false;
}

export function otpauthUrl(secretBase32: string, account: string) {
  return `otpauth://totp/${encodeURIComponent(`Uncoil admin:${account}`)}?secret=${secretBase32}&issuer=${encodeURIComponent("Uncoil admin")}`;
}
