// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deny: vi.fn(),
  listTraces: vi.fn(),
  traceHistogram: vi.fn(),
  traceStats: vi.fn(),
  traceFacets: vi.fn(),
  traceErrorGroups: vi.fn(),
}));

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: mocks.deny }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: vi.fn() }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/fix-check", () => ({ withFixChecks: vi.fn() }));
vi.mock("@/lib/tinybird", () => ({
  listTraces: mocks.listTraces,
  traceHistogram: mocks.traceHistogram,
  traceStats: mocks.traceStats,
  traceFacets: mocks.traceFacets,
  traceErrorGroups: mocks.traceErrorGroups,
  resolveTraceFlowFilters: async (_projectId: string, filters: unknown) => filters,
  FACET_KEYS: ["modelId"],
}));

import { GET } from "./route";

function call(query: string) {
  return GET(new NextRequest(`http://localhost/api/projects/p1/traces?${query}`), { params: Promise.resolve({ projectId: "p1" }) });
}

describe("GET /api/projects/[projectId]/traces facets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deny.mockResolvedValue(null);
    mocks.listTraces.mockResolvedValue({ rows: [], total: 0, page: 0, pageSize: 25 });
    mocks.traceHistogram.mockResolvedValue({ bucketSeconds: 60, buckets: [] });
    mocks.traceStats.mockResolvedValue({ traces: 0 });
    mocks.traceFacets.mockResolvedValue({ modelId: [{ value: "m", traces: 1 }] });
  });

  it("facets=only returns just the counts and the range", async () => {
    const response = await call("facets=only&from=1000000&to=2000000");
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["facets", "range"]);
    expect(body.facets.modelId[0].value).toBe("m");
    expect(mocks.listTraces).not.toHaveBeenCalled();
    expect(mocks.traceHistogram).not.toHaveBeenCalled();
    expect(mocks.traceStats).not.toHaveBeenCalled();
  });

  it("a plain request returns facets null and computes the rest", async () => {
    for (const query of ["", "facets=0"]) {
      const body = await (await call(query)).json();
      expect(body.facets).toBeNull();
      expect(body.rows).toEqual([]);
    }
    expect(mocks.traceFacets).not.toHaveBeenCalled();
  });

  it("facets=1 keeps the combined answer", async () => {
    const body = await (await call("facets=1")).json();
    expect(body.facets.modelId).toBeDefined();
    expect(body.rows).toEqual([]);
    expect(mocks.listTraces).toHaveBeenCalledTimes(1);
  });

  it("denies unauthorized requests before any query, including facets=only", async () => {
    const { NextResponse } = await import("next/server");
    mocks.deny.mockResolvedValue(NextResponse.json({ error: "Unauthorized" }, { status: 401 }));
    const response = await call("facets=only");
    expect(response.status).toBe(401);
    expect(mocks.traceFacets).not.toHaveBeenCalled();
  });
});
