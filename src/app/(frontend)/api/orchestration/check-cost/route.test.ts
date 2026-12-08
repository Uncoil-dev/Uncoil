import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getFunctionName, type FunctionReference } from "convex/server";

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";

const query = vi.fn();
const mutation = vi.fn();
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query, mutation }) }));

const { POST } = await import("./route");
const { apiKeyProjectCache } = await import("@/lib/ingest-cache");

function post(body: string) {
  return POST(
    new NextRequest("http://localhost/api/orchestration/check-cost", {
      method: "POST",
      body,
      headers: { authorization: "Bearer uncoil_sk_live_test", "content-type": "application/json" },
    }),
  );
}

describe("POST /api/orchestration/check-cost", () => {
  beforeEach(() => apiKeyProjectCache.clear());

  it("resolves a repeated key once through the shared key cache", async () => {
    query.mockReset();
    query.mockResolvedValue({ _id: "p1" });
    mutation.mockResolvedValue({ allowed: true, currentCost: 0 });
    await post(JSON.stringify({ runId: "r1", incrementUsd: 0.1 }));
    await post(JSON.stringify({ runId: "r1", incrementUsd: 0.1 }));
    const keyLookups = query.mock.calls.filter(([ref]) => getFunctionName(ref as FunctionReference<"query">) === "projects:getProjectByApiKey");
    expect(keyLookups).toHaveLength(1);
  });

  it("rejects an infinite increment before calling Convex", async () => {
    const response = await post('{"runId":"r1","incrementUsd":1e999}');
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "incrementUsd must be a non-negative number" });
    expect(query).not.toHaveBeenCalled();
    expect(mutation).not.toHaveBeenCalled();
  });

  it.each(["null", "[]", "5", '"text"'])("rejects the non-object JSON body %s with 422", async (raw) => {
    const response = await post(raw);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error: "Request body must be a JSON object" });
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects a run id over 200 characters before calling Convex", async () => {
    const response = await post(JSON.stringify({ runId: "x".repeat(201), incrementUsd: 1 }));
    expect(response.status).toBe(422);
    expect(query).not.toHaveBeenCalled();
  });

  it("allows a valid request when the project has no runtime policy", async () => {
    query.mockResolvedValueOnce({ _id: "p1" }).mockResolvedValueOnce(null);
    const response = await post(JSON.stringify({ runId: "x".repeat(200), incrementUsd: 0.5 }));
    expect(await response.json()).toEqual({ allowed: true, reason: "no_policy" });
  });
  it("refuses an increment over the project's per-run ceiling", async () => {
    // The route calls Convex without a signed-in user, so only key-scoped queries return data.
    const answers: Record<string, unknown> = {
      "projects:getProjectByApiKey": { _id: "p1" },
      "projects:getRuntimePolicyByApiKey": { enforcementMode: "enforce", maxCostPerRun: 1 },
    };
    query.mockImplementation(async (ref: FunctionReference<"query">) => answers[getFunctionName(ref)] ?? null);
    mutation.mockResolvedValueOnce({ allowed: false, currentCost: 2 });
    const response = await post(JSON.stringify({ runId: "r1", incrementUsd: 2 }));
    expect(await response.json()).toEqual({ allowed: false, reason: "maxCostPerRun", currentCost: 2, ceiling: 1 });
  });
});

describe("per-user daily cap", () => {
  // A small stand-in for the shared Convex counters, keyed by period like the real table.
  function useCounters(policy: Record<string, unknown>) {
    const counters = new Map<string, number>();
    query.mockReset();
    mutation.mockReset();
    query.mockImplementation(async (ref: FunctionReference<"query">) =>
      ({ "projects:getProjectByApiKey": { _id: "p1" }, "projects:getRuntimePolicyByApiKey": policy })[getFunctionName(ref)] ?? null,
    );
    mutation.mockImplementation(async (_ref, args: { period: string; incrementUsd: number; maxCost: number }) => {
      const current = counters.get(args.period) ?? 0;
      if (current + args.incrementUsd > args.maxCost) return { allowed: false, currentCost: current };
      counters.set(args.period, current + args.incrementUsd);
      return { allowed: true, currentCost: current + args.incrementUsd };
    });
    return counters;
  }

  it("refuses a user over the cap and still allows another user", async () => {
    useCounters({ enforcementMode: "enforce", maxCostPerUserPerDay: 1 });
    expect(await (await post(JSON.stringify({ runId: "r1", incrementUsd: 0.8, endUserId: "alice" }))).json()).toEqual({ allowed: true });
    expect(await (await post(JSON.stringify({ runId: "r2", incrementUsd: 0.5, endUserId: "alice" }))).json()).toEqual({
      allowed: false,
      reason: "maxCostPerUserPerDay",
      currentCost: 0.8,
      ceiling: 1,
    });
    expect(await (await post(JSON.stringify({ runId: "r3", incrementUsd: 0.5, endUserId: "bob" }))).json()).toEqual({ allowed: true });
  });

  it("does not add a capped user's refused call to the project's daily counter", async () => {
    const counters = useCounters({ enforcementMode: "enforce", maxCostPerDay: 10, maxCostPerUserPerDay: 1 });
    await post(JSON.stringify({ runId: "r1", incrementUsd: 0.8, endUserId: "alice" }));
    const refused = await post(JSON.stringify({ runId: "r2", incrementUsd: 0.5, endUserId: "alice" }));
    expect((await refused.json()).reason).toBe("maxCostPerUserPerDay");
    expect(counters.get(`day:${new Date().toISOString().slice(0, 10)}`)).toBe(0.8);
  });

  it("counts each user under their own day key", async () => {
    const counters = useCounters({ enforcementMode: "enforce", maxCostPerUserPerDay: 5 });
    await post(JSON.stringify({ runId: "r1", incrementUsd: 1, endUserId: "alice" }));
    expect([...counters.keys()]).toEqual([`user:alice:day:${new Date().toISOString().slice(0, 10)}`]);
  });

  it("ignores the cap when no endUserId is sent", async () => {
    const counters = useCounters({ enforcementMode: "enforce", maxCostPerUserPerDay: 1 });
    expect(await (await post(JSON.stringify({ runId: "r1", incrementUsd: 5 }))).json()).toEqual({ allowed: true });
    expect(counters.size).toBe(0);
  });

  it.each<[unknown, string]>([["", "empty"], ["x".repeat(201), "too long"], [42, "not a string"]])(
    "rejects endUserId %s (%s) with 422",
    async (endUserId: unknown) => {
      useCounters({ enforcementMode: "enforce", maxCostPerUserPerDay: 1 });
      const response = await post(JSON.stringify({ runId: "r1", incrementUsd: 1, endUserId }));
      expect(response.status).toBe(422);
      expect(mutation).not.toHaveBeenCalled();
    },
  );
});
