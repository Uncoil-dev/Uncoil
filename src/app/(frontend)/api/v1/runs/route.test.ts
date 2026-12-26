import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const listTraces = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
vi.mock("@/lib/tinybird", () => ({ listTraces: (...args: unknown[]) => listTraces(...args) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");
const { apiKeyProjectCache } = await import("@/lib/ingest-cache");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");

function get(search = "", headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request(`http://localhost/api/v1/runs${search}`, { headers }));
}

const row = {
  runId: "run_1", traceName: "support-agent", startedAt: "2026-01-01T00:00:00.000Z", durationMs: 1200, spanCount: 4,
  errorCount: 1, totalCostUsd: 0.02, inputTokens: 100, outputTokens: 50, firstErrorMessage: "failed with sk-abcdefghijklmnopqrstuvwxyz123456",
};

beforeEach(() => {
  apiKeyProjectCache.clear();
  query.mockReset();
  listTraces.mockReset();
  query.mockImplementation(async (_fn: unknown, args: { apiKeyHash?: string }) => (args.apiKeyHash ? { _id: "proj_A" } : null));
  listTraces.mockResolvedValue({ rows: [row], total: 1, page: 0, pageSize: 10 });
});

describe("GET /api/v1/runs", () => {
  it("rejects a missing or malformed key without touching data", async () => {
    expect((await get("", {})).status).toBe(401);
    expect((await get("", { authorization: "Bearer nope" })).status).toBe(401);
    expect(listTraces).not.toHaveBeenCalled();
  });

  it("rejects an unknown or paused key with 401 and no key material", async () => {
    query.mockResolvedValue(null);
    const response = await get();
    expect(response.status).toBe(401);
    expect(JSON.stringify(await response.json())).not.toContain(KEY);
    expect(listTraces).not.toHaveBeenCalled();
  });

  it.each(["status=bogus", "outcome=bogus", "outcome=recovered", "limit=0", "limit=21", "limit=abc", "sinceMinutes=0", "sinceMinutes=10081", "minCostUsd=-1", "minCostUsd=abc", "minDurationMs=1e3", "minDurationMs=-5", "cursor=garbage", "cursor=e30"])("returns 400 for %s", async (search) => {
    expect((await get(`?${search}`)).status).toBe(400);
  });

  it("returns newest-first run summaries with redacted errors", async () => {
    const response = await get("?status=failed&agentName=support-agent&limit=5");
    expect(response.status).toBe(200);
    const { runs } = await response.json();
    expect(runs).toEqual([
      { runId: "run_1", name: "support-agent", status: "failed", outcome: "failed", startedAt: row.startedAt, durationMs: 1200, spanCount: 4, totalCostUsd: 0.02, totalTokens: 150, firstError: expect.any(String) },
    ]);
    expect(runs[0].firstError).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
    const [, filters] = listTraces.mock.calls[0];
    expect(filters).toMatchObject({ status: "error", sort: "startedAt", direction: "desc", pageSize: 20, page: 0 });
    expect(filters.facets).toEqual({ traceName: ["support-agent"] });
  });

  it("pages through runs with next_cursor over a fixed time window", async () => {
    const make = (n: number) => ({ ...row, runId: `run_${n}` });
    const all = Array.from({ length: 45 }, (_, i) => make(i));
    listTraces.mockImplementation(async (_p: string, f: { page: number; pageSize: number }) => ({
      rows: all.slice(f.page * f.pageSize, (f.page + 1) * f.pageSize), total: all.length, page: f.page, pageSize: f.pageSize,
    }));
    const seen: string[] = [];
    let cursor: string | null = null;
    let requests = 0;
    do {
      const body: { runs: { runId: string }[]; next_cursor: string | null } = await (await get(`?limit=15${cursor ? `&cursor=${cursor}` : ""}`)).json();
      seen.push(...body.runs.map((r) => r.runId));
      cursor = body.next_cursor;
      requests += 1;
    } while (cursor && requests < 10);
    expect(seen).toEqual(all.map((r) => r.runId));
    expect(requests).toBe(3);
    expect(cursor).toBeNull();
    const windows = new Set(listTraces.mock.calls.map(([, f]) => `${f.fromMs}-${f.toMs}`).slice(1));
    expect(windows.size).toBe(1);
  });

  it("passes cost, duration and model filters through to the trace query", async () => {
    const response = await get("?minCostUsd=0.5&minDurationMs=2000&model=gpt-4o&agentName=support-agent");
    expect(response.status).toBe(200);
    const [, filters] = listTraces.mock.calls[0];
    expect(filters).toMatchObject({ minCostUsd: 0.5, minLatencyMs: 2000, facets: { traceName: ["support-agent"], modelId: ["gpt-4o"] } });
  });

  it("keeps status=failed as any run with a failed step, and outcome=failed as runs that ended failed", async () => {
    await get("?status=failed");
    await get("?outcome=failed");
    const [byStatus, byOutcome] = listTraces.mock.calls.map(([, filters]) => filters);
    expect(byStatus.status).toBe("error");
    expect(byStatus.failedOnly).toBeUndefined();
    expect(byOutcome).toMatchObject({ status: "all", failedOnly: true, endedOnly: true });
  });

  it("filters by release tag", async () => {
    await get("?release=v1.4.0");
    const [, filters] = listTraces.mock.calls[0];
    expect(filters.facets).toEqual({ release: ["v1.4.0"] });
  });

  it("leaves the new filters unset when omitted", async () => {
    await get();
    const [, filters] = listTraces.mock.calls[0];
    expect(filters.minCostUsd).toBeUndefined();
    expect(filters.minLatencyMs).toBeUndefined();
    expect(filters.facets).toBeUndefined();
  });

  it("only reads the project that owns the key", async () => {
    await get();
    expect(listTraces.mock.calls[0][0]).toBe("proj_A");
    apiKeyProjectCache.clear();
    query.mockImplementation(async (_fn: unknown, args: { apiKeyHash?: string }) => (args.apiKeyHash ? { _id: "proj_B" } : null));
    await get("?projectId=proj_A");
    expect(listTraces.mock.calls[1][0]).toBe("proj_B");
  });
});
