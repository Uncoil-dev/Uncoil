import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";

const query = vi.fn();
const mutation = vi.fn();
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query, mutation }) }));
const lookup = vi.fn();
vi.mock("@/lib/api-key-auth", () => ({ lookupProjectByKeyHash: (hash: string) => lookup(hash) }));

const { GET, POST, DELETE } = await import("./route");

const url = "http://localhost/api/guard/halts";
const auth = { authorization: "Bearer uncoil_sk_live_test", "content-type": "application/json" };
const send = (handler: typeof POST, method: string, body: unknown) =>
  handler(new NextRequest(url, { method, body: JSON.stringify(body), headers: auth }));

beforeEach(() => { query.mockReset(); mutation.mockReset(); lookup.mockReset(); lookup.mockResolvedValue({ _id: "p1" }); });

describe("/api/guard/halts", () => {
  it("rejects a request without an Uncoil key", async () => {
    const response = await GET(new NextRequest(`${url}?runId=r1`));
    expect(response.status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it("refuses an expired key before checking halts", async () => {
    lookup.mockResolvedValueOnce(null);
    expect((await GET(new NextRequest(`${url}?runId=r1`, { headers: auth }))).status).toBe(401);
    expect(query).not.toHaveBeenCalled();
  });

  it("reports the halt that applies to a run", async () => {
    query.mockResolvedValueOnce({ halt: { scope: "agent", target: "planner", reason: "runaway" }, maxCostUsd: 2 });
    const response = await GET(new NextRequest(`${url}?runId=r1&agent=planner`, { headers: auth }));
    expect(await response.json()).toEqual({ halted: true, maxCostUsd: 2, scope: "agent", target: "planner", reason: "runaway" });
    expect(query.mock.calls[0][1]).toMatchObject({ runId: "r1", agent: "planner" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("says not halted when nothing applies, and 401 for an unknown key", async () => {
    query.mockResolvedValueOnce({ halt: null, maxCostUsd: null }).mockResolvedValueOnce(null);
    expect(await (await GET(new NextRequest(url, { headers: auth }))).json()).toEqual({ halted: false, maxCostUsd: null });
    expect((await GET(new NextRequest(url, { headers: auth }))).status).toBe(401);
  });

  it("turns a project halt on and clears an agent halt", async () => {
    mutation.mockResolvedValueOnce({ scope: "project", target: "", reason: "big red button" }).mockResolvedValueOnce({ cleared: 1 });
    expect(await (await send(POST, "POST", { scope: "project", reason: "big red button" })).json()).toEqual({ halted: true, scope: "project", target: "", reason: "big red button" });
    expect(await (await send(DELETE, "DELETE", { scope: "agent", target: "planner" })).json()).toEqual({ halted: false, cleared: 1 });
    expect(mutation.mock.calls[1][1]).toMatchObject({ scope: "agent", target: "planner" });
  });

  it("answers 402 with an upgrade link when a Free project tries to turn the kill switch on", async () => {
    mutation.mockResolvedValueOnce({ upgradeRequired: true });
    const response = await send(POST, "POST", { scope: "project" });
    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ code: "upgrade_required", upgradeUrl: "https://www.uncoil.dev/pricing" });
  });

  it.each([
    [{ scope: "everything" }, 'scope must be "run", "agent" or "project"'],
    [{ scope: "run" }, "target is required for run and agent halts (at most 200 characters)"],
    [{ scope: "agent", target: "x".repeat(201) }, "target is required for run and agent halts (at most 200 characters)"],
    [{ scope: "project", reason: 5 }, "reason must be a string"],
  ])("rejects %j before calling Convex", async (body, error) => {
    const response = await send(POST, "POST", body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ error });
    expect(mutation).not.toHaveBeenCalled();
  });
});
