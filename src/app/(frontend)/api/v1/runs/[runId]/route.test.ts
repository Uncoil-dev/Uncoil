import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const getRunSummary = vi.fn();
const getSpansForRun = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
vi.mock("@/lib/tinybird", () => ({ getRunSummary: (...args: unknown[]) => getRunSummary(...args), getSpansForRun: (...args: unknown[]) => getSpansForRun(...args) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");

function get(runId = "run_1", headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request(`http://localhost/api/v1/runs/${runId}`, { headers }), { params: Promise.resolve({ runId }) });
}

const row = {
  runId: "run_1", traceName: "support-agent", startedAt: "2026-01-01T00:00:00.000Z", durationMs: 1200, spanCount: 4,
  errorCount: 1, totalCostUsd: 0.02, inputTokens: 100, outputTokens: 50, firstErrorMessage: "failed with sk-abcdefghijklmnopqrstuvwxyz123456",
};

beforeEach(() => {
  query.mockReset();
  getRunSummary.mockReset();
  getSpansForRun.mockReset();
  getSpansForRun.mockResolvedValue([
    { spanId: "s1", parentSpanId: "", spanType: "agent", toolName: "support-agent", modelId: "", errorType: "", errorMessage: "" },
    { spanId: "s2", parentSpanId: "s1", spanType: "tool", toolName: "search_orders", modelId: "", errorType: "TimeoutError", errorMessage: "timed out" },
  ]);
  query.mockImplementation(async (_fn: unknown, args: { apiKeyHash?: string }) => (args.apiKeyHash ? { _id: "proj_A" } : null));
  getRunSummary.mockResolvedValue(row);
});

describe("GET /api/v1/runs/[runId]", () => {
  it("rejects a missing key without touching data", async () => {
    expect((await get("run_1", {})).status).toBe(401);
    expect(getRunSummary).not.toHaveBeenCalled();
  });

  it("returns the run summary with a redacted error, read from the key's project only", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    const { run } = await response.json();
    expect(run).toMatchObject({ runId: "run_1", name: "support-agent", status: "failed", totalTokens: 150 });
    expect(run.firstError).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
    expect(getRunSummary.mock.calls[0].slice(0, 2)).toEqual(["proj_A", "run_1"]);
  });

  it("names the first failing step for a failed run and none for a clean one", async () => {
    const { failure } = await (await get()).json();
    expect(failure).toMatchObject({ stepId: "s2", stepName: "search_orders", stepIndex: 1, parentChain: ["support-agent"] });
    expect(getSpansForRun).toHaveBeenCalledWith("run_1", "proj_A");
    getSpansForRun.mockClear();
    getRunSummary.mockResolvedValue({ ...row, errorCount: 0 });
    expect((await (await get()).json()).failure).toBeNull();
    expect(getSpansForRun).not.toHaveBeenCalled();
  });

  it("shows the newest fix note saved for the same failure", async () => {
    query.mockImplementation(async (_fn: unknown, args: { apiKeyHash?: string; fingerprint?: string }) => {
      if (args.fingerprint !== undefined) return [{ id: "f1", fingerprint: args.fingerprint, note: "raise the timeout", runId: "run_0", createdAt: 1000 }];
      return args.apiKeyHash ? { _id: "proj_A" } : null;
    });
    const { known_fix } = await (await get()).json();
    expect(known_fix).toEqual({ note: "raise the timeout", runId: "run_0", createdAt: "1970-01-01T00:00:01.000Z" });
    getRunSummary.mockResolvedValue({ ...row, errorCount: 0 });
    expect((await (await get()).json()).known_fix).toBeNull();
  });

  it("still returns the run with failure null when the spans read fails", async () => {
    getSpansForRun.mockRejectedValue(new Error("spans down"));
    const response = await get();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.run).toMatchObject({ runId: "run_1", status: "failed" });
    expect(body.failure).toBeNull();
  });

  it("returns 404 when the run is not in the key's project", async () => {
    getRunSummary.mockResolvedValue(null);
    expect((await get("run_other")).status).toBe(404);
  });

  it("returns 503 when run data cannot be read", async () => {
    getRunSummary.mockRejectedValue(new Error("down"));
    expect((await get()).status).toBe(503);
  });
});
