import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const queries: unknown[] = [];
let project: Record<string, unknown> | null = null;

// Only the Convex client is stubbed; key parsing, hashing and region checks run for real.
vi.mock("convex/_generated/api", () => ({ api: { projects: { getProjectByApiKey: "getProjectByApiKey" } } }));
vi.mock("@/lib/convex", () => ({
  getConvexClient: () => ({
    query: async (_fn: unknown, args: unknown) => {
      queries.push(args);
      return project;
    },
  }),
}));

import { generateApiKey, getApiKeyDisplayParts, getWrongRegionApiKeyResponse, hashApiKey, isUncoilApiKey } from "./api-keys";
import { lookupProjectByKeyHash, projectForApiKeyRequest } from "./api-key-auth";

const SAMPLE = "uncoil_sk_live_eu_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

beforeEach(() => {
  queries.length = 0;
  project = null;
  vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "test-secret");
});
afterEach(() => vi.unstubAllEnvs());

describe("api key helpers", () => {
  it("generates unique prefixed keys with 32 hex characters of randomness", () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(isUncoilApiKey(a)).toBe(true);
    expect(a).toMatch(/^uncoil_sk_live_[a-z]+_[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });

  it("hashes deterministically and depends on the secret", () => {
    const first = hashApiKey(SAMPLE);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(hashApiKey(SAMPLE)).toBe(first);
    expect(first).not.toContain(SAMPLE);
    vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "other-secret");
    expect(hashApiKey(SAMPLE)).not.toBe(first);
  });

  it("refuses to hash without a secret instead of using an empty one", () => {
    vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "");
      expect(() => hashApiKey(SAMPLE)).toThrow(/HASH_SECRET/);
  });

  it("only recognises Uncoil key prefixes", () => {
    expect(isUncoilApiKey(SAMPLE)).toBe(true);
    expect(isUncoilApiKey("uncoil_sk_live_xxxx")).toBe(true);
    expect(isUncoilApiKey("sk-xxxxxxxx")).toBe(false);
    expect(isUncoilApiKey("")).toBe(false);
  });

  it("keeps keys with an earlier prefix valid in their own region", () => {
    const key = `earlier_sk_live_eu_${"a".repeat(32)}`;
    expect(isUncoilApiKey(key)).toBe(true);
    expect(isUncoilApiKey(`sk_live_${"a".repeat(32)}`)).toBe(false);
    expect(getWrongRegionApiKeyResponse(key)).toBeNull();
    expect(getWrongRegionApiKeyResponse(`earlier_sk_live_us_${"a".repeat(32)}`)?.status).toBe(401);
  });

  it("stores only the last four characters for display", () => {
    expect(getApiKeyDisplayParts(SAMPLE).apiKeyLast4).toBe("xxxx");
    expect(getApiKeyDisplayParts("uncoil_sk_live_eu_abcdef0123456789").apiKeyLast4).toBe("6789");
  });

  it("points a key from another region to its own ingest URL with a 401", async () => {
    const otherRegion = generateApiKey().startsWith("uncoil_sk_live_eu_") ? "uncoil_sk_live_us_xxxxxxxx" : "uncoil_sk_live_eu_xxxxxxxx";
    const res = getWrongRegionApiKeyResponse(otherRegion);
    expect(res?.status).toBe(401);
    const body = await res!.json();
    expect(body.code).toBe("wrong_region");
    expect(body.ingestUrl).toMatch(/\/api\/ingest$/);
  });

  it("lets a key for this deployment's region through", () => {
    expect(getWrongRegionApiKeyResponse(generateApiKey())).toBeNull();
  });
});

describe("projectForApiKeyRequest", () => {
  const req = (authorization?: string) => new Request("https://x.test/api", { headers: authorization ? { authorization } : {} });

  it("rejects missing, non-bearer and non-Uncoil credentials without querying Convex", async () => {
    for (const header of [undefined, "Basic abc", "Bearer ", "Bearer sk-other-provider"]) {
      const result = await projectForApiKeyRequest(req(header));
      expect("error" in result && result.error.status).toBe(401);
    }
    expect(queries).toHaveLength(0);
  });

  it("looks the project up by hash, never by the plaintext key", async () => {
    project = { _id: "p1", name: "Demo", redactionRules: ["email"] };
    const key = generateApiKey();
    const result = await projectForApiKeyRequest(req(`Bearer   ${key}  `));
    expect(result).toEqual({ projectId: "p1", projectName: "Demo", redactionRules: ["email"] });
    expect(queries).toEqual([{ apiKeyHash: hashApiKey(key) }]);
  });

  it("drops redaction rules when redaction is switched off", async () => {
    project = { _id: "p1", name: "Demo", redactionEnabled: false, redactionRules: ["email"] };
    const result = await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`));
    expect(result).toMatchObject({ projectId: "p1", redactionRules: undefined });
  });

  it("refuses a send-only key on read routes and lets it make runtime calls", async () => {
    project = { _id: "p1", name: "Demo", apiKeyScope: "ingest" };
    const read = await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`));
    expect("error" in read && read.error.status).toBe(403);
    expect("error" in read && (await read.error.json()).code).toBe("key_scope");
    expect(await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`), "runtime")).toMatchObject({ projectId: "p1" });
  });

  it("refuses a read-only key on routes that change data", async () => {
    project = { _id: "p1", name: "Demo", apiKeyScope: "read" };
    expect(await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`))).toMatchObject({ projectId: "p1" });
    const manage = await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`), "manage");
    expect("error" in manage && manage.error.status).toBe(403);
  });

  it("refuses a key whose expiry passed while it was cached", async () => {
    project = { _id: "p1", name: "Demo", apiKeyExpiresAt: Date.now() - 1 };
    const result = await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`));
    expect("error" in result && (await result.error.json()).code).toBe("key_expired");
  });

  it("lookups used by SDK runtime routes treat an expired cached key as unknown", async () => {
    project = { _id: "p1", name: "Demo", apiKeyExpiresAt: Date.now() - 1 };
    expect(await lookupProjectByKeyHash(hashApiKey(generateApiKey()))).toBeNull();
  });

  it("returns 401 for an unknown key", async () => {
    const result = await projectForApiKeyRequest(req(`Bearer ${generateApiKey()}`));
    expect("error" in result && result.error.status).toBe(401);
  });
});
