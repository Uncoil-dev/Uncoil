import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// The route runs unchanged with its real cache-window and fallback logic. Only the external
// services (session, Convex, Redis cache, analytics queries) are stubbed.
const stubs: Record<string, string> = {
  "next/server": `export const NextRequest = class {}; export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200 }) };`,
  "convex/_generated/api": `export const api = { projects: { getProjectById: "getProjectById" }, analyticsCache: { reserveStatsRefresh: "reserve", upsertStatsCache: "upsert", getStatsCache: "getCache" } };`,
  "@/lib/auth-server": `export const isAuthenticated = async () => globalThis.__stats.authed;`,
  "@/lib/convex-server": `export const getAuthedConvexClient = async () => ({
    query: async (fn) => { if (globalThis.__stats.refuse) throw new Error("access check failed"); return fn === "getCache" ? globalThis.__stats.convexCache : globalThis.__stats.project; },
    mutation: async (fn, args) => fn === "upsert" ? { dailyCosts: args.dailyCosts, modelCosts: [], toolCosts: [], userCosts: [], meta: { updatedAt: Date.now(), ageMs: 0 } } : { allowed: true },
  })`,
  "@/lib/redis-cache": `
    export const getJsonCache = async () => globalThis.__stats.redis;
    export const setJsonCache = async (key, value) => { globalThis.__stats.stored.push({ key, value }); };
    export const isFreshCache = (p, ttl) => typeof p?.meta?.updatedAt === "number" && Date.now() - p.meta.updatedAt <= ttl;
    export const withCacheReason = (p, reason, cacheStatus) => ({ ...p, meta: { ...p.meta, source: "cache", cacheStatus, reason } });`,
  "@/lib/tinybird": `
    const hit = (name) => async () => {
      globalThis.__stats.calls.push(name);
      if (globalThis.__stats.fail) throw new Error("down");
      return name === "daily" ? [{ day: "2026-11-01", totalCostUsd: 1, spanCount: 2 }] : [];
    };
    export const analyticsBackend = () => "clickhouse";
    export const getDailyCosts = hit("daily");
    export const getCostByModel = hit("model");
    export const getCostByTool = hit("tool");
    export const getCostByUser = hit("user");`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier === "@/lib/run-cache-keys") return next(${JSON.stringify(new URL("../../../../../../lib/run-cache-keys.ts", import.meta.url).href)}, context);
    if (specifier in stubs) return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type State = { authed: boolean; project: unknown; redis: unknown; convexCache: unknown; fail: boolean; refuse: boolean; calls: string[]; stored: Array<{ key: string; value: unknown }> };
const g = globalThis as unknown as { __stats: State };
const { GET } = await import("./route.ts");

type Body = { unavailable?: boolean; dailyCosts: unknown[]; meta: { reason: string; cacheStatus: string } };
const request = (query = "") => ({ nextUrl: new URL(`http://localhost/api/projects/p1/stats${query}`) }) as never;
const call = (query?: string) => GET(request(query), { params: Promise.resolve({ projectId: "p1" }) }) as unknown as Promise<{ body: Body; status: number }>;
const cached = (ageMs: number) => ({ dailyCosts: [], modelCosts: [], toolCosts: [], userCosts: [], meta: { source: "analytics", cacheStatus: "fresh", updatedAt: Date.now() - ageMs, ageMs } });

beforeEach(() => {
  g.__stats = { authed: true, project: { _id: "p1" }, redis: null, convexCache: null, fail: false, refuse: false, calls: [], stored: [] };
});

test("signed-out requests are rejected before any analytics query runs", async () => {
  g.__stats.authed = false;
  assert.equal((await call()).status, 401);
  assert.equal(g.__stats.calls.length, 0);
});

test("a fresh cache entry is served without querying analytics", async () => {
  g.__stats.redis = cached(60_000);
  const res = await call();
  assert.equal(res.body.meta.reason, "cache_fresh");
  assert.equal(g.__stats.calls.length, 0);
  assert.equal(g.__stats.stored.length, 0);
});

test("a stale cache entry is recomputed with one query per breakdown and stored", async () => {
  g.__stats.redis = cached(11 * 60_000);
  const res = await call("?days=7");
  assert.equal(res.body.meta.reason, "cache_miss");
  assert.equal(res.body.meta.cacheStatus, "fresh");
  assert.deepEqual([...g.__stats.calls].sort(), ["daily", "model", "tool", "user"]);
  assert.deepEqual(g.__stats.stored.map((s) => s.key), ["analytics:stats:p1:7"]);
});

test("a missing cache recomputes, and a manual refresh bypasses a fresh entry", async () => {
  assert.equal((await call()).body.meta.reason, "cache_miss");
  assert.equal(g.__stats.calls.length, 4);

  g.__stats.calls = [];
  g.__stats.redis = cached(1_000);
  assert.equal((await call("?refresh=manual")).body.meta.reason, "manual_refresh");
  assert.equal(g.__stats.calls.length, 4);
});

test("an analytics failure returns the empty unavailable payload instead of an error", async () => {
  g.__stats.fail = true;
  const res = await call();
  assert.equal(res.status, 200);
  assert.equal(res.body.unavailable, true);
  assert.deepEqual(res.body.dailyCosts, []);
  assert.equal(res.body.meta.reason, "tinybird_error");
  assert.equal(res.body.meta.cacheStatus, "unavailable");
  assert.equal(g.__stats.calls.length, 4);
  assert.equal(g.__stats.stored.length, 0);
});

test("an analytics failure serves a recent Convex cache entry as stale", async () => {
  g.__stats.fail = true;
  g.__stats.convexCache = cached(60 * 60_000);
  const res = await call();
  assert.equal(res.body.unavailable, true);
  assert.equal(res.body.meta.cacheStatus, "stale");
  assert.equal(g.__stats.stored.length, 1);
});

test("cached costs are not served when the project check itself failed", async () => {
  g.__stats.refuse = true;
  g.__stats.redis = cached(60_000);
  const res = await call();
  assert.equal(res.body.meta.cacheStatus, "unavailable");
  assert.equal(g.__stats.calls.length, 0);
});

test("cached costs still cover an analytics outage once the project check passed", async () => {
  g.__stats.fail = true;
  g.__stats.redis = cached(60 * 60_000);
  assert.equal((await call()).body.meta.cacheStatus, "stale");
});
