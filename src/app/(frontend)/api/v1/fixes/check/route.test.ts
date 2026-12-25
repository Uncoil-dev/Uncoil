import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
const getSpansForRun = vi.fn();
const tinybirdRows = vi.fn();

vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query }) }));
// ClickHouse is the external service here: each query gets a canned answer by what it asks for.
vi.mock("@/lib/tinybird", async (actual) => ({
  ...(await actual<typeof import("@/lib/tinybird")>()),
  getSpansForRun: (...args: unknown[]) => getSpansForRun(...args),
  getStepsForRun: (...args: unknown[]) => getSpansForRun(...args),
  tinybirdRows: (sql: string) => tinybirdRows(sql),
}));
vi.mock("@/lib/crash-report", () => ({ reportHandledError: vi.fn() }));
vi.mock("@/lib/redis-cache", () => ({ consumeRateLimit: async () => ({ allowed: true }) }));

import { openApiV1 } from "@/lib/openapi-v1";

process.env.UNCOIL_API_KEY_HASH_SECRET = "test-secret";
const { GET } = await import("./route");

const FIX_AT = Date.now() - 3_600_000;
const KEY = ["uncoil", "sk", "live", "abcdef0123456789"].join("_");
const get = (search: string, headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) => GET(new Request(`http://localhost/api/v1/fixes/check${search}`, { headers }));
let checkSql: string[] = [];
function answer({ group, release }: { group: string | null; release: string | null }) {
  checkSql = [];
  tinybirdRows.mockImplementation(async (sql: string) => {
    if (sql.includes("AS id FROM spans")) return group ? [{ id: group }] : [];
    if (sql.includes("min(createdAt) AS first")) return [{ first: release ?? "1970-01-01 00:00:00", n: release ? 3 : 0 }];
    if (sql.includes("count() OVER () AS cohorts")) return [{ environment: "prod", traceName: "agent", operation: '["search",""]', cohorts: 1 }];
    if (sql.includes("SELECT toolName FROM spans")) return []; // no tool came back empty in the failed runs
    checkSql.push(sql);
    return [{ runsSameLength: 120, runsBefore: 120, failedBefore: 9, runsAfter: 140, failedAfter: 0, lastFailedRunId: "", lastFailedAt: "1970-01-01 00:00:00" }];
  });
}
const failing = [{ spanId: "s1", parentSpanId: "", spanType: "tool", toolName: "search", modelId: "", errorType: "TimeoutError", errorMessage: "timed out", createdAt: "2026-12-24 01:00:00.000" }];

beforeEach(() => {
  for (const fn of [query, getSpansForRun, tinybirdRows]) fn.mockReset();
  query.mockImplementation(async (_fn: unknown, args: { fingerprint?: string }) =>
    args.fingerprint !== undefined ? [{ id: "f1", fingerprint: args.fingerprint, note: "raised the timeout", createdAt: FIX_AT }] : { _id: "proj_A", name: "A" });
  getSpansForRun.mockResolvedValue(failing);
  answer({ group: "abc123", release: null });
});

describe("/api/v1/fixes/check", () => {
  it("needs a key, and a run or group", async () => {
    expect((await get("?runId=r1", {})).status).toBe(401);
    expect((await get("")).status).toBe(400);
    expect((await get("?group=not-hex&since=2h")).status).toBe(400);
    expect((await get("?group=abc123")).status).toBe(400);
    expect((await get("?group=abc123&since=2000-01-01")).status).toBe(400);
    expect(checkSql).toHaveLength(0);
  });

  it("checks a failed run's error group since the newest saved fix by default", async () => {
    const response = await get("?runId=r1");
    expect(response.status).toBe(200);
    expect(getSpansForRun).toHaveBeenCalledWith("r1", "proj_A");
    const { check } = await response.json();
    expect(check).toMatchObject({ groupId: "abc123", since: new Date(FIX_AT).toISOString(), runsAfter: 140, failedAfter: 0, status: "fixed", lastFailedRunId: null });
    expect(checkSql[0]).toContain("projectId = 'proj_A'");
    expect(checkSql[0]).toContain("= 'abc123'");
  });

  it("returns the fields the OpenAPI document and the SDK type name, with a readable cohort", async () => {
    const { check } = await (await get("?runId=r1")).json();
    const schema = openApiV1.components.schemas.FixCheck;
    expect(Object.keys(check).sort()).toEqual(Object.keys(schema.properties).filter((key) => !["recent", "runsWithoutStep", "quietRunsBefore", "emptyStep"].includes(key)).sort());
    expect(Object.keys(check.cohort).sort()).toEqual([...schema.properties.cohort.required].sort());
    expect(check.cohort).toEqual({ environment: "prod", traceName: "agent", toolName: "search", modelId: "", others: 0 });
  });

  it("adds the last 24 hours on their own when the fix is over two days old", async () => {
    const { check } = await (await get("?group=abc123&since=7d")).json();
    expect(Object.keys(check.recent).sort()).toEqual([...openApiV1.components.schemas.FixCheck.properties.recent.required].sort());
    expect(check.recent.hours).toBe(24);
    expect(checkSql[0]).toContain("AS runsRecent");
  });

  it("says so when no fix is saved yet, or the run did not fail", async () => {
    query.mockImplementation(async (_fn: unknown, args: { fingerprint?: string }) => (args.fingerprint !== undefined ? [] : { _id: "proj_A", name: "A" }));
    expect((await get("?runId=r1")).status).toBe(404);
    answer({ group: null, release: null });
    expect((await get("?runId=r1&since=2h")).status).toBe(404);
    expect(checkSql).toHaveLength(0);
  });

  it("reads since as a time, then as a release name", async () => {
    const before = Date.now();
    const { check } = await (await get("?group=ABC123&since=2h")).json();
    expect(check.groupId).toBe("abc123");
    expect(Date.parse(check.since)).toBeGreaterThanOrEqual(before - 2 * 3_600_000 - 1000);
    answer({ group: "abc123", release: "2026-12-01 08:00:00" });
    expect((await (await get("?group=abc123&since=v1.4.0")).json()).check.since).toBe("2026-12-01T08:00:00.000Z");
    answer({ group: "abc123", release: null });
    expect((await get("?group=abc123&since=v9")).status).toBe(404);
  });
});
