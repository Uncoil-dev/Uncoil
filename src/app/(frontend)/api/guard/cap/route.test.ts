import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";

const mutation = vi.fn();
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ mutation }) }));

const { PUT } = await import("./route");

const put = (body: unknown, authorization: string | null = "Bearer uncoil_sk_live_test") =>
  PUT(new NextRequest("http://localhost/api/guard/cap", { method: "PUT", body: JSON.stringify(body), headers: authorization ? { authorization } : {} }));

beforeEach(() => mutation.mockReset());

describe("/api/guard/cap", () => {
  it("rejects a request without an Uncoil key", async () => {
    expect((await put({ maxCostUsd: 5 }, null)).status).toBe(401);
    expect(mutation).not.toHaveBeenCalled();
  });

  it("sets and removes the cap", async () => {
    mutation.mockResolvedValueOnce({ maxCostUsd: 5 }).mockResolvedValueOnce({ maxCostUsd: null });
    expect(await (await put({ maxCostUsd: 5 })).json()).toEqual({ maxCostUsd: 5 });
    expect(await (await put({ maxCostUsd: null })).json()).toEqual({ maxCostUsd: null });
    expect(mutation.mock.calls[0][1]).toMatchObject({ maxCostUsd: 5 });
  });

  it("answers 402 for a Free project", async () => {
    mutation.mockResolvedValueOnce({ upgradeRequired: true });
    const response = await put({ maxCostUsd: 5 });
    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ code: "upgrade_required" });
  });

  it.each([{}, { maxCostUsd: 0 }, { maxCostUsd: "5" }, { maxCostUsd: -2 }, { maxCostUsd: 1e9 }])("rejects %j before calling Convex", async (body) => {
    expect((await put(body)).status).toBe(422);
    expect(mutation).not.toHaveBeenCalled();
  });
});
