import { beforeEach, describe, expect, it, vi } from "vitest";

// The route runs with its real key parsing, region check and hashing. Only Convex and the rate
// limiter are stubbed.
const state = vi.hoisted(() => ({ limited: false, project: null as unknown, paused: false, lookups: [] as string[], limits: [] as string[], agentRun: null as unknown, asked: null as unknown }));

vi.mock("convex/_generated/api", () => ({ api: { projects: { getProjectByApiKey: "getProjectByApiKey", isApiKeyPaused: "isApiKeyPaused" } } }));
vi.mock("@/lib/cli-login", () => ({
  overLimit: async (key: string) => {
    state.limits.push(key);
    return state.limited;
  },
  requestIp: () => "1.1.1.1",
}));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: async () => undefined }));
vi.mock("@/lib/newest-agent-run", () => ({
  newestOtherRun: async () => ({ name: "billing", startedAt: "2026-01-01T00:00:00Z" }),
  newestAgentRun: async (projectId: string, agent: unknown) => {
    state.asked = agent;
    if (state.agentRun instanceof Error) throw state.agentRun;
    return state.agentRun && { ...(state.agentRun as object), projectId };
  },
}));
vi.mock("@/lib/convex", () => ({
  getConvexClient: () => ({
    query: async (fn: unknown, args: { apiKeyHash: string }) => {
      if (fn === "isApiKeyPaused") return state.paused;
      state.lookups.push(args.apiKeyHash);
      return state.project;
    },
  }),
}));

process.env.UNCOIL_REGION = "eu";
process.env.NEXT_PUBLIC_UNCOIL_REGION = "eu";
process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";

const { GET } = await import("./route");
const { apiKeyProjectCache } = await import("@/lib/ingest-cache");

const call = (authorization?: string, query = "", runs?: string) =>
  GET({ url: `https://eu.cloud.uncoil.dev/api/sdk/whoami${query}`, headers: { get: (name: string) => (name === "x-uncoil-runs" ? runs : authorization) ?? null } } as never) as Promise<Response>;

describe("GET /api/sdk/whoami", () => {
  beforeEach(() => {
    apiKeyProjectCache.clear();
    state.limited = false;
    state.paused = false;
    state.project = { _id: "p1", name: "Support bot", planTier: "pro", apiKeyLastUsedAt: 1_700_000_000_000 };
    state.lookups = [];
    state.limits = [];
    state.agentRun = null;
  });

  it("rejects a missing or malformed key before any lookup", async () => {
    expect((await call()).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    expect((await call("Basic uncoil_sk_live_eu_abc")).status).toBe(401);
    expect(state.lookups).toHaveLength(0);
    expect(state.limits).toHaveLength(0);
  });

  it("points a key from another region at its own region", async () => {
    const res = await call("Bearer uncoil_sk_live_us_abc");
    const body = await res.json();
    expect(res.status).toBe(401);
    expect(body.code).toBe("wrong_region");
    expect(body.region).toBe("us");
    expect(state.lookups).toHaveLength(0);
  });

  it("answers 429 with Retry-After when over the limit", async () => {
    state.limited = true;
    const res = await call("Bearer uncoil_sk_live_eu_abc");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(state.limits).toEqual(["sdk-whoami:1.1.1.1"]);
    expect(state.lookups).toHaveLength(0);
  });

  it("says a paused key is paused instead of calling it invalid", async () => {
    state.project = null;
    state.paused = true;
    const res = await call("Bearer uncoil_sk_live_eu_paused");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "key_paused" });
  });

  it("returns 401 when no project owns the key", async () => {
    state.project = null;
    expect((await call("Bearer uncoil_sk_live_eu_abc")).status).toBe(401);
    expect(state.lookups).toHaveLength(1);
  });

  it("looks a repeated key up once through the shared key cache", async () => {
    await call("Bearer uncoil_sk_live_eu_abc");
    await call("Bearer uncoil_sk_live_eu_abc");
    expect(state.lookups).toHaveLength(1);
  });

  it("returns the project for a valid key without caching", async () => {
    const res = await call("Bearer  uncoil_sk_live_eu_abc ");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ projectId: "p1", projectName: "Support bot", planTier: "pro", lastUsedAt: 1_700_000_000_000 });
    expect(state.lookups[0]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("adds the newest agent run only when asked, and leaves it out when it cannot be read", async () => {
    const ask = async (query = "?agentRun=1", runs?: string) => (await call("Bearer uncoil_sk_live_eu_abc", query, runs)).json();
    expect(await ask("?agentRun=1&agent=support", "a,b%2C%20%C3%A9,%zz")).toMatchObject({ projectId: "p1", agentRun: null, otherRun: { name: "billing" } });
    expect(state.asked).toEqual({ runIds: ["a", "b, é"], name: "support" });
    state.agentRun = { runId: "run_1", name: "support", steps: 7 };
    expect(await ask()).toMatchObject({ agentRun: { runId: "run_1", name: "support", projectId: "p1" }, otherRun: null });
    expect(await ask("")).not.toHaveProperty("agentRun");
    state.agentRun = new Error("analytics down");
    const failed = await ask();
    expect(failed).toMatchObject({ projectId: "p1" });
    expect(failed).not.toHaveProperty("agentRun");
  });

  it("does not tell a send-only key what the agent's run is called", async () => {
    state.project = { _id: "p1", name: "Support bot", apiKeyScope: "ingest" };
    state.agentRun = { runId: "run_1", name: "support", steps: 7 };
    const body = await (await call("Bearer uncoil_sk_live_eu_abc", "?agentRun=1")).json();
    expect(body.agentRun).toMatchObject({ runId: "run_1", name: "" });
    state.agentRun = null;
    expect((await (await call("Bearer uncoil_sk_live_eu_abc", "?agentRun=1")).json()).otherRun).toMatchObject({ name: "" });
  });

  it("stops honouring a revoked key once the 30 second cache window ends", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_800_000_000_000);
      expect((await call("Bearer uncoil_sk_live_eu_abc")).status).toBe(200);
      state.project = null; // key rotated or paused
      vi.advanceTimersByTime(29_000);
      expect((await call("Bearer uncoil_sk_live_eu_abc")).status).toBe(200);
      vi.advanceTimersByTime(1_000);
      expect((await call("Bearer uncoil_sk_live_eu_abc")).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });
});
