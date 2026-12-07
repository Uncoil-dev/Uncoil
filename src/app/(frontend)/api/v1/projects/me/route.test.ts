import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");
const { apiKeyProjectCache } = await import("@/lib/ingest-cache");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");

function get(headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request("http://localhost/api/v1/projects/me", { headers }));
}

beforeEach(() => {
  apiKeyProjectCache.clear();
  query.mockReset();
  query.mockResolvedValue({ _id: "proj_A", name: "Support bot", redactionRules: ["secret-rule"] });
});

describe("GET /api/v1/projects/me", () => {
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
});
