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
