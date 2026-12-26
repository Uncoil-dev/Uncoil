import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();

const consumeRateLimit = vi.fn();

vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");
const { apiKeyProjectCache, pausedKeyCache } = await import("@/lib/ingest-cache");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");

function get(headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request("http://localhost/api/v1/projects/me", { headers }));
}

beforeEach(() => {
  apiKeyProjectCache.clear();
  pausedKeyCache.clear();
  query.mockReset();
  consumeRateLimit.mockReset();
  consumeRateLimit.mockResolvedValue({ allowed: true, remaining: 119, retryAfterSeconds: 60 });
  query.mockResolvedValue({ _id: "proj_A", name: "Support bot", redactionRules: ["secret-rule"] });
});

describe("GET /api/v1/projects/me", () => {
  it("says a paused key is paused, and answers repeat calls without asking the database again", async () => {
    query.mockResolvedValueOnce(null).mockResolvedValueOnce(true);
    for (let call = 0; call < 3; call++) {
      const response = await get();
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: "key_paused", error: expect.stringContaining("Turn it back on") });
    }
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("returns the id and name of the key's project and nothing else", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ project: { id: "proj_A", name: "Support bot" } });
  });

  it("looks the key up once and serves repeat requests from the shared key cache", async () => {
    await get();
    await get();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing key and an unknown key with 401", async () => {
    expect((await get({})).status).toBe(401);
    query.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
  });

  it("answers 429 with rate-limit headers once the key is over its per-minute limit", async () => {
    consumeRateLimit.mockResolvedValue({ allowed: false, remaining: 0, retryAfterSeconds: 42 });
    const response = await get();
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("42");
    expect(response.headers.get("X-RateLimit-Limit")).toBe("120");
    expect(response.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect((await response.json()).code).toBe("rate_limit_exceeded");
  });

  it("keeps serving when the limiter store is unreachable", async () => {
    consumeRateLimit.mockRejectedValue(new Error("REDIS_URL is not set"));
    expect((await get()).status).toBe(200);
  });
});
