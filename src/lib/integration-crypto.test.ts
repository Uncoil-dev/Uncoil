import { describe, expect, test } from "vitest";
import { decryptIntegrationSecret, encryptIntegrationSecret, isEncryptedIntegrationSecret, isLegacyIntegrationSecret } from "./integration-crypto";

const key = Buffer.alloc(32, 7).toString("base64");

describe("integration secret encryption", () => {
  test("round trips with a versioned AES-GCM envelope", async () => {
    const envelope = await encryptIntegrationSecret("erp-secret", key);
    expect(isEncryptedIntegrationSecret(envelope)).toBe(true);
    expect(envelope).not.toContain("erp-secret");
    expect(await decryptIntegrationSecret(envelope, key)).toBe("erp-secret");
  });

  test("uses a fresh IV for each encryption", async () => {
    const first = await encryptIntegrationSecret("same", key);
    const second = await encryptIntegrationSecret("same", key);
    expect(first).not.toBe(second);
  });

  test("rejects a wrong key and invalid key length", async () => {
    const envelope = await encryptIntegrationSecret("secret", key);
    await expect(decryptIntegrationSecret(envelope, Buffer.alloc(32, 8).toString("base64"))).rejects.toThrow("Unable to decrypt");
    await expect(encryptIntegrationSecret("secret", Buffer.alloc(16).toString("base64"))).rejects.toThrow("32 bytes");
  });
});

describe("context-bound envelopes", () => {
  test("opens only for the context it was sealed for", async () => {
    const envelope = await encryptIntegrationSecret("sk-xxxxxxxxxxxx", key, "project-a");
    expect(envelope.startsWith("v2.")).toBe(true);
    expect(await decryptIntegrationSecret(envelope, key, "project-a")).toBe("sk-xxxxxxxxxxxx");
    await expect(decryptIntegrationSecret(envelope, key, "project-b")).rejects.toThrow("Unable to decrypt");
    await expect(decryptIntegrationSecret(envelope, key)).rejects.toThrow("Unable to decrypt");
  });

  test("unbound envelopes are refused when a stored key is opened", async () => {
    const legacy = await encryptIntegrationSecret("sk-xxxxxxxxxxxx", key);
    await expect(decryptIntegrationSecret(legacy, key, "project-a", true)).rejects.toThrow("Unbound");
    const bound = await encryptIntegrationSecret("sk-xxxxxxxxxxxx", key, "project-a");
    expect(await decryptIntegrationSecret(bound, key, "project-a", true)).toBe("sk-xxxxxxxxxxxx");
  });

  test("legacy unbound envelopes still open for other uses and are flagged", async () => {
    const legacy = await encryptIntegrationSecret("sk-xxxxxxxxxxxx", key);
    expect(isLegacyIntegrationSecret(legacy)).toBe(true);
    expect(await decryptIntegrationSecret(legacy, key, "project-a")).toBe("sk-xxxxxxxxxxxx");
  });
});
