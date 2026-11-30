import { NextRequest } from "next/server";
import { beforeEach, expect, test, vi } from "vitest";

const query = vi.fn();
const mutation = vi.fn();

vi.mock("@/lib/auth-server", () => ({ isAuthenticated: vi.fn(async () => true) }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query, mutation }) }));
vi.mock("@/lib/redis-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/redis-cache")>()),
  getJsonCache: vi.fn(async () => null),
  setJsonCache: vi.fn(async () => undefined),
}));
vi.mock("@/lib/tinybird", () => ({
  analyticsBackend: () => "clickhouse",
  getSpansForRun: vi.fn(),
}));

const { GET } = await import("./route");
const { isAuthenticated } = await import("@/lib/auth-server");
const { getSpansForRun } = await import("@/lib/tinybird");

const request = () =>
  GET(new NextRequest("https://uncoil.test/api/projects/p1/runs/r1/spans"), {
    params: Promise.resolve({ projectId: "p1", runId: "r1" }),
  });

const span = (spanId: string, createdAt: number) => ({ spanId, runId: "r1", projectId: "p1", createdAt });

beforeEach(() => {
  vi.mocked(isAuthenticated).mockResolvedValue(true);
  vi.mocked(getSpansForRun).mockReset();
  query.mockReset().mockResolvedValue({ status: "completed" });
  // The cache mutation echoes the stored meta, as the Convex function does.
  mutation.mockReset().mockImplementation(async () => ({
    spans: [],
    meta: { source: "analytics", cacheStatus: "fresh", updatedAt: 1, ageMs: 0 },
  }));
});

test("unauthenticated requests get 401 without reading spans", async () => {
  vi.mocked(isAuthenticated).mockResolvedValue(false);
  const response = await request();
  expect(response.status).toBe(401);
  expect(getSpansForRun).not.toHaveBeenCalled();
});

test("a run outside the project returns 404 without reading spans", async () => {
  query.mockResolvedValue(null);
  const response = await request();
  expect(response.status).toBe(404);
  expect(getSpansForRun).not.toHaveBeenCalled();
});

test("spans are returned in the order the analytics reader gives them", async () => {
  vi.mocked(getSpansForRun).mockResolvedValue([span("a", 1), span("b", 2), span("c", 3)] as never);
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.spans.map((s: { spanId: string }) => s.spanId)).toEqual(["a", "b", "c"]);
  expect(body.spans[0]).toMatchObject({ inputTokens: 0, errorType: "", attachments: "[]" });
});

test("a run with no spans yet returns an empty list that is not marked unavailable", async () => {
  vi.mocked(getSpansForRun).mockResolvedValue([]);
  const response = await request();
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.spans).toEqual([]);
  expect(body.unavailable).toBeUndefined();
});
