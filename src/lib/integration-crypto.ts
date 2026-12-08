const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("base64");
}

function base64ToBytes(value: string) {
  return new Uint8Array(Buffer.from(value, "base64"));
}

function keyBytes(key: string) {
  const bytes = base64ToBytes(key);
  if (bytes.byteLength !== 32) throw new Error("Integration encryption key must decode to 32 bytes");
  return bytes;
}

/**
 * Encrypts a secret. With a `context` (the owning project id) the envelope is v2 and the context is
 * authenticated as AES-GCM associated data, so the ciphertext only opens for that same context.
 */
export async function encryptIntegrationSecret(value: string, base64Key: string, context?: string) {
  if (!value) throw new Error("Integration secret cannot be empty");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", keyBytes(base64Key), "AES-GCM", false, ["encrypt"]);
  const params: AesGcmParams = context ? { name: "AES-GCM", iv, additionalData: encoder.encode(context) } : { name: "AES-GCM", iv };
  const ciphertext = await crypto.subtle.encrypt(params, key, encoder.encode(value));
  return `${context ? "v2" : "v1"}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ciphertext))}`;
}

/**
 * Opens a v2 envelope only with the context it was sealed for. Unbound v1 envelopes are refused when a
 * context is required (`requireContext`), which is how stored keys are opened.
 */
export async function decryptIntegrationSecret(envelope: string, base64Key: string, context?: string, requireContext = false) {
  const [version, ivValue, ciphertextValue] = envelope.split(".");
  if ((version !== "v1" && version !== "v2") || !ivValue || !ciphertextValue) throw new Error("Invalid integration secret envelope");
  const iv = base64ToBytes(ivValue);
  if (iv.byteLength !== 12) throw new Error("Invalid integration secret IV");
  if (requireContext && version !== "v2") throw new Error("Unbound integration secret; save the key again");
  if (version === "v2" && !context) throw new Error("Unable to decrypt integration secret");
  const key = await crypto.subtle.importKey("raw", keyBytes(base64Key), "AES-GCM", false, ["decrypt"]);
  const params: AesGcmParams = version === "v2" ? { name: "AES-GCM", iv, additionalData: encoder.encode(context) } : { name: "AES-GCM", iv };
  try {
    const plaintext = await crypto.subtle.decrypt(params, key, base64ToBytes(ciphertextValue));
    return decoder.decode(plaintext);
  } catch {
    throw new Error("Unable to decrypt integration secret");
  }
}

export function isEncryptedIntegrationSecret(value: string) {
  return /^v[12]\.[A-Za-z0-9+/]+=*\.[A-Za-z0-9+/]+=*$/.test(value);
}

/** True for envelopes sealed without a context; they are no longer accepted for use and need the key saved again. */
export function isLegacyIntegrationSecret(value: string) {
  return value.startsWith("v1.");
}
