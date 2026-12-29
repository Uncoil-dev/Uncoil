// @vitest-environment node
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  deny: vi.fn(),
  query: vi.fn(),
  listTraces: vi.fn(),
  traceHistogram: vi.fn(),
  traceStats: vi.fn(),
  traceFacets: vi.fn(),
  traceErrorGroups: vi.fn(),
}));

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: mocks.deny }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: mocks.query }) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/fix-check", () => ({ withFixChecks: vi.fn(async (_projectId: string, groups: unknown) => groups) }));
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

function call(query: string, projectId = "p1") {
  return GET(new NextRequest(`http://localhost/api/projects/${projectId}/traces?${query}`), { params: Promise.resolve({ projectId }) });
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

  it("rows=only returns just the runs", async () => {
    mocks.listTraces.mockResolvedValue({ rows: [{ runId: "r1" }], total: 1, page: 0, pageSize: 10 });
    expect(await (await call("rows=only&traceName=refund")).json()).toEqual({ rows: [{ runId: "r1" }] });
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

  it("hides a secret in the example of an error group", async () => {
    mocks.listTraces.mockResolvedValue({ rows: [], total: 0, page: 0, pageSize: 25 });
    mocks.query.mockResolvedValueOnce({}).mockResolvedValue({ redactionEnabled: true });
    mocks.traceErrorGroups.mockResolvedValue({ total: 1, groups: [{ id: "g1", message: "login failed for order 1182", sample: "login failed for order 1182: password=Tr0ub4dor-9x" }] });
    const text = await (await call("errors=1", "groups")).text();
    expect(text).toContain("order 1182: password=[REDACTED_SECRET]");
  });

  it("hides secrets in previews and errors stored readable, unless the project turned hiding off", async () => {
    const row = { runId: "r1", inputPreview: '{"password":"Tr0ub4dor-9x","city":"Oslo"}', outputPreview: '{"note":"ok","password":"Tr0ub4dor-9x', firstErrorMessage: "login failed: password=Tr0ub4dor-9x" };
    mocks.listTraces.mockResolvedValue({ rows: [row], total: 1, page: 0, pageSize: 25 });
    mocks.query.mockResolvedValue({ redactionEnabled: true });
    const hidden = await (await call("", "on")).json();
    expect(JSON.stringify(hidden)).not.toContain("Tr0ub4dor");
    expect(hidden.rows[0].inputPreview).toContain("Oslo");
    expect(hidden.total).toBe(1);
    mocks.query.mockResolvedValue({ redactionEnabled: false });
    expect((await (await call("", "off")).json()).rows).toEqual([row]);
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
