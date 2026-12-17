import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const getSpansForRun = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
vi.mock("@/lib/tinybird", () => ({ getSpansForRun: (...args: unknown[]) => getSpansForRun(...args) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");

const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");

function get(search = "", headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) {
  return GET(new Request(`http://localhost/api/v1/runs/run_1/spans${search}`, { headers }), { params: Promise.resolve({ runId: "run_1" }) });
}

const span = (n: number) => ({
  spanId: `s${n}`, parentSpanId: "", spanType: "llm", toolName: "", modelId: "m", latencyMs: 10, costUsd: 0.001,
  inputTokens: 5, outputTokens: 6, createdAt: "2026-01-01 00:00:00", input: "mail me at jo@example.com", output: "ok",
  errorType: "", errorMessage: "", metadata: { contact: "jo@example.com" },
});

beforeEach(() => {
  query.mockReset();
  getSpansForRun.mockReset();
  query.mockImplementation(async () => ({ _id: "proj_A" }));
  getSpansForRun.mockResolvedValue([span(1), span(2), span(3)]);
});

describe("GET /api/v1/runs/[runId]/spans", () => {
  it("rejects a missing key without reading spans", async () => {
    expect((await get("", {})).status).toBe(401);
    expect(getSpansForRun).not.toHaveBeenCalled();
  });

  it.each(["limit=0", "limit=501", "limit=abc"])("returns 400 for %s", async (search) => {
    expect((await get(`?${search}`)).status).toBe(400);
  });

  it("scopes the read to the key's project, redacts, and honors limit", async () => {
    const response = await get("?limit=2");
    expect(response.status).toBe(200);
    expect(getSpansForRun).toHaveBeenCalledWith("run_1", "proj_A");
    const body = await response.json();
    expect(body.total).toBe(3);
    expect(body.spans).toHaveLength(2);
    expect(JSON.stringify(body)).not.toContain("jo@example.com");
    expect(body.spans[0]).toMatchObject({ spanId: "s1", parentSpanId: null, type: "llm" });
  });

  it("returns 404 when the run has no spans in the project", async () => {
    getSpansForRun.mockResolvedValue([]);
    expect((await get()).status).toBe(404);
  });

  it("returns 503 when analytics fails", async () => {
    getSpansForRun.mockRejectedValue(new Error("down"));
    expect((await get()).status).toBe(503);
  });
});

it("masks nested metadata on the v1 read path", async () => {
  let metadata: unknown = { message: "fixture" + "@example.com", value: "uncoil_sk_" + "eu_abcdefghijk" };
  for (let i = 0; i < 5; i++) metadata = { items: [metadata] };
  getSpansForRun.mockResolvedValue([{ ...span(1), metadata }]);
  const response = await get();
  const body = JSON.stringify(await response.json());
  expect(body).not.toContain("fixture" + "@example.com");
  expect(body).not.toContain("uncoil_sk_" + "eu_abcdefghijk");
});
