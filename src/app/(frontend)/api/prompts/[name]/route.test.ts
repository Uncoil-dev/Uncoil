import { beforeEach, describe, expect, it, vi } from "vitest";

// Only Convex and the region lookup are stubbed; the route runs its real key and parameter checks.
const state = vi.hoisted(() => ({ lookups: [] as unknown[], wrongRegion: false, prompt: null as unknown }));

vi.mock("convex/_generated/api", () => ({ api: { prompts: { resolveByApiKey: "resolveByApiKey" } } }));
vi.mock("@/lib/api-keys", () => ({
  isUncoilApiKey: (key: string) => key.startsWith("uncoil_sk_live_"),
  getWrongRegionApiKeyResponse: () =>
    state.wrongRegion ? Response.json({ error: "This API key belongs to the EU region.", code: "wrong_region" }, { status: 401 }) : null,
  hashApiKey: (key: string) => "hash:" + key,
}));
vi.mock("@/lib/convex", () => ({
  getConvexClient: () => ({
    query: async (_fn: unknown, args: unknown) => {
      state.lookups.push(args);
      return state.prompt;
    },
  }),
}));

const { GET } = await import("./route");

const call = (key: string) =>
  GET(
    { headers: new Headers({ authorization: `Bearer ${key}` }), nextUrl: new URL("http://localhost/api/prompts/greeting") } as never,
    { params: Promise.resolve({ name: "greeting" }) },
  );

describe("GET /api/prompts/[name]", () => {
  beforeEach(() => {
    state.lookups = [];
    state.wrongRegion = false;
    state.prompt = { name: "greeting", content: "Hi" };
  });

  it("rejects a malformed key before any lookup", async () => {
    const res = await call("nope");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid API key" });
    expect(state.lookups).toHaveLength(0);
  });

  it("returns the region error for a key from the other region", async () => {
    state.wrongRegion = true;
    const res = await call("uncoil_sk_live_abc");
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("wrong_region");
    expect(state.lookups).toHaveLength(0);
  });

  it("resolves the prompt for a valid key", async () => {
    const res = await call("uncoil_sk_live_abc");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "greeting", content: "Hi" });
    expect(state.lookups).toEqual([{ apiKeyHash: "hash:uncoil_sk_live_abc", name: "greeting", environment: "production", now: expect.any(Number) }]);
  });
});
