import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/project-route-access", () => ({ denyProjectAccess: async () => null }));
vi.mock("@/lib/auth-server", () => ({ isAuthenticated: async () => true }));
vi.mock("@/lib/convex-server", () => ({ getAuthedConvexClient: async () => ({ query: async () => null }) }));
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query: async () => ({ _id: "proj_A" }) }) }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: async () => ({ allowed: true, remaining: 119, retryAfterSeconds: 60 }), peekRateLimit: async () => ({ used: 1, limit: 10, remaining: 9, resetSeconds: 5 }) }));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/tinybird", () => ({
  listTraces: async () => ({ rows: [], total: 0, page: 0, pageSize: 10 }),
  resolveTraceFlowFilters: async (_id: string, filters: unknown) => filters,
  costBreakdown: async () => ({ total: 0 }),
  traceSteps: async () => ({ rows: [] }),
  validStepSort: () => "startedAt",
  traceStats: async () => ({}),
  traceHistogram: async () => [],
  traceActivity: async () => [],
}));

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");
const params = { params: Promise.resolve({ projectId: "proj_A" }) };
const req = (path: string, headers: Record<string, string> = {}) => new NextRequest(`http://localhost${path}`, { headers });

const routes: Array<[string, () => Promise<Response>]> = [
  ["v1/runs", async () => (await import("@/app/(frontend)/api/v1/runs/route")).GET(req("/api/v1/runs", { authorization: `Bearer ${KEY}` }))],
  ["costs", async () => (await import("@/app/(frontend)/api/projects/[projectId]/costs/route")).GET(req("/api/projects/proj_A/costs"), params)],
  ["steps", async () => (await import("@/app/(frontend)/api/projects/[projectId]/steps/route")).GET(req("/api/projects/proj_A/steps"), params)],
  ["comparison", async () => (await import("@/app/(frontend)/api/projects/[projectId]/comparison/route")).GET(req("/api/projects/proj_A/comparison"), params)],
  ["ingest-quota", async () => (await import("@/app/(frontend)/api/projects/[projectId]/ingest-quota/route")).GET(req("/api/projects/proj_A/ingest-quota"), params)],
  ["traces/activity", async () => (await import("@/app/(frontend)/api/projects/[projectId]/traces/activity/route")).GET(req("/api/projects/proj_A/traces/activity"), params)],
];

describe("tenant JSON routes", () => {
  it.each(routes)("%s responds with private, no-store", async (_name, call) => {
    const response = await call();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});
