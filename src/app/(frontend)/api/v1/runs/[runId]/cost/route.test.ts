import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const getSpansForRun = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: (...args: unknown[]) => getSpansForRun(...args) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");

function get(headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request("http://localhost/api/v1/runs/run_1/cost", { headers }), { params: Promise.resolve({ runId: "run_1" }) });
}

const span = (n: number, costUsd: number, input = `q${n}`) => ({
  spanId: `s${n}`, parentSpanId: "", spanType: "tool", toolName: "search", modelId: "", costUsd, inputTokens: 0,
  createdAt: `2026-01-01 00:00:0${n}`, input,
});

beforeEach(() => {
  query.mockReset();
  getSpansForRun.mockReset();
  query.mockImplementation(async () => ({ _id: "proj_A" }));
});

describe("GET /api/v1/runs/[runId]/cost", () => {
  it("rejects a missing key without reading spans", async () => {
    expect((await get({})).status).toBe(401);
    expect(getSpansForRun).not.toHaveBeenCalled();
  });

  it("scopes the read to the key's project and returns the breakdown", async () => {
    getSpansForRun.mockResolvedValue([span(1, 0.03, "same"), span(2, 0.01, "same")]);
    const response = await get();
    expect(response.status).toBe(200);
    expect(getSpansForRun).toHaveBeenCalledWith("run_1", "proj_A");
    const body = await response.json();
    expect(body.totalUsd).toBeCloseTo(0.04);
    expect(body.wastedUsd).toBeCloseTo(0.01);
    expect(body.steps[0]).toMatchObject({ spanId: "s1", name: "search", repeated: false });
  });

  it("returns 404 for a run that is not in the key's project", async () => {
    getSpansForRun.mockResolvedValue([]);
    expect((await get()).status).toBe(404);
  });

  it("returns 503 when analytics fails", async () => {
    getSpansForRun.mockRejectedValue(new Error("down"));
    expect((await get()).status).toBe(503);
  });
});
