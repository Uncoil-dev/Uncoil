import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.parse("2030-01-15T12:00:00.000Z");
const DAY = "2030-01-15";
const RANGE_DAYS = 7;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", {
      name: "Test",
      clerkOrgId: "org",
      clerkUserId: "owner",
    }),
  );
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }) };
}

type Harness = Awaited<ReturnType<typeof setup>>;

function seedCache(
  { t, projectId }: Harness,
  ageMs: number,
  lastManualAgeMs?: number,
) {
  return t.run((ctx) =>
    ctx.db.insert("analyticsStatsCache", {
      projectId,
      rangeDays: RANGE_DAYS,
      dailyCosts: [],
      modelCosts: [],
      updatedAt: NOW - ageMs,
      source: "test",
      lastManualRefreshAt:
        lastManualAgeMs === undefined ? undefined : NOW - lastManualAgeMs,
    }),
  );
}

function seedReads({ t }: Harness, readCount: number) {
  return t.run((ctx) =>
    ctx.db.insert("tinybirdReadBudget", { day: DAY, readCount, updatedAt: NOW }),
  );
}

function reads({ t }: Harness) {
  return t.run(async (ctx) => {
    const row = await ctx.db
      .query("tinybirdReadBudget")
      .withIndex("by_day", (q) => q.eq("day", DAY))
      .unique();
    return row?.readCount ?? null;
  });
}

function reserve(h: Harness, refresh: "normal" | "manual") {
  return h.owner.mutation(api.analyticsCache.reserveStatsRefresh, {
    projectId: h.projectId as Id<"projects">,
    rangeDays: RANGE_DAYS,
    refresh,
  });
}

test("a fresh cache blocks a normal refresh without spending reads", async () => {
  const h = await setup();
  await seedCache(h, 60_000);
  const result = await reserve(h, "normal");
  expect(result.allowed).toBe(false);
  expect(result.reason).toBe("cache_fresh");
  expect(result.cache?.meta.cacheStatus).toBe("fresh");
  expect(await reads(h)).toBeNull();
});

test("a stale cache allows a normal refresh", async () => {
  const h = await setup();
  await seedCache(h, 11 * 60 * 1000);
  const result = await reserve(h, "normal");
  expect(result).toMatchObject({ allowed: true, reason: null });
  expect(result.cache?.meta.cacheStatus).toBe("stale");
});

test("a second manual refresh inside the cooldown is rate limited", async () => {
  const h = await setup();
  await seedCache(h, 60 * 60 * 1000);
  expect((await reserve(h, "manual")).allowed).toBe(true);
  vi.setSystemTime(NOW + 10_000);
  const second = await reserve(h, "manual");
  expect(second.allowed).toBe(false);
  expect(second.reason).toBe("rate_limited");
  expect(await reads(h)).toBe(3);
  vi.setSystemTime(NOW + 31_000);
  expect((await reserve(h, "manual")).allowed).toBe(true);
  expect(await reads(h)).toBe(6);
});

test("an allowed reservation adds three reads to the day's count", async () => {
  const h = await setup();
  expect((await reserve(h, "normal")).allowed).toBe(true);
  expect(await reads(h)).toBe(3);
  await seedCache(h, 60 * 60 * 1000);
  expect((await reserve(h, "normal")).allowed).toBe(true);
  expect(await reads(h)).toBe(6);
});

test("a manual refresh near the soft limit returns budget_low, a normal one still runs", async () => {
  const h = await setup();
  await seedReads(h, 847);
  const manual = await reserve(h, "manual");
  expect(manual.allowed).toBe(false);
  expect(manual.reason).toBe("budget_low");
  expect(await reads(h)).toBe(847);
  const normal = await reserve(h, "normal");
  expect(normal).toMatchObject({ allowed: true, reason: "budget_low" });
  expect(await reads(h)).toBe(850);
});

test("a manual refresh just below the soft limit is allowed without a warning", async () => {
  const h = await setup();
  await seedReads(h, 846);
  expect(await reserve(h, "manual")).toMatchObject({ allowed: true, reason: null });
  expect(await reads(h)).toBe(849);
});

test("any refresh at the hard limit returns budget_hard_limit", async () => {
  const h = await setup();
  await seedReads(h, 977);
  for (const refresh of ["normal", "manual"] as const) {
    const result = await reserve(h, refresh);
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("budget_hard_limit");
  }
  expect(await reads(h)).toBe(977);
});

test("a normal refresh just below the hard limit is still allowed", async () => {
  const h = await setup();
  await seedReads(h, 976);
  expect(await reserve(h, "normal")).toMatchObject({
    allowed: true,
    reason: "budget_low",
  });
  expect(await reads(h)).toBe(979);
});

/** Identities as the sign-in token carries them: the workspace arrives as `org_id` and `org_role`. */
const ROLES = ["owner", "admin", "member", "annotator", "viewer"] as const;
const SPAN = {
  spanId: "s1", runId: "r1", projectId: "p", spanType: "llm", input: "", output: "", latencyMs: 1, costUsd: 1,
  modelId: "", toolName: "", parentSpanId: "", metadata: {}, createdAt: "2030-01-15T12:00:00.000Z",
};
const COSTS = { dailyCosts: [{ day: DAY, totalCostUsd: 2, spanCount: 1 }], modelCosts: [] };

function cacheCalls(h: Harness, identity: Record<string, string> | null) {
  const as = identity ? h.t.withIdentity(identity) : h.t;
  const projectId = h.projectId as Id<"projects">;
  const stats = { projectId, rangeDays: RANGE_DAYS };
  const run = { projectId, runId: "r1" };
  return {
    readStats: () => as.query(api.analyticsCache.getStatsCache, stats),
    readSpans: () => as.query(api.analyticsCache.getRunSpanCache, run),
    reserveStats: () => as.mutation(api.analyticsCache.reserveStatsRefresh, { ...stats, refresh: "normal" }),
    reserveSpans: () => as.mutation(api.analyticsCache.reserveRunSpanRefresh, { ...run, runStatus: "completed", refresh: "normal" }),
    saveStats: () => as.mutation(api.analyticsCache.upsertStatsCache, { ...stats, ...COSTS, refresh: "normal" }),
    saveSpans: () => as.mutation(api.analyticsCache.upsertRunSpanCache, { ...run, runStatus: "completed", spans: [SPAN], refresh: "normal" }),
  };
}

test.each(ROLES)("a teammate with the %s role gets costs and steps of a project someone else created", async (role) => {
  const h = await setup();
  const calls = cacheCalls(h, { subject: "teammate", org_id: "org", org_role: role });
  expect((await calls.reserveStats()).allowed).toBe(true);
  expect((await calls.reserveSpans()).allowed).toBe(true);
  expect((await calls.saveStats()).dailyCosts).toEqual(COSTS.dailyCosts);
  expect((await calls.saveSpans()).spans).toEqual([SPAN]);

  // Read-only roles get the answer, but what they send never becomes what the team sees.
  const stored = role !== "viewer" && role !== "annotator";
  expect((await calls.readStats()) !== null).toBe(stored);
  expect((await calls.readSpans()) !== null).toBe(stored);
});

test("a viewer reads what is cached and cannot replace it", async () => {
  const h = await setup();
  const creator = cacheCalls(h, { subject: "owner", org_id: "org", org_role: "owner" });
  await creator.saveStats();
  await creator.saveSpans();
  const viewer = { subject: "viewer", org_id: "org", org_role: "viewer" };
  const as = h.t.withIdentity(viewer);
  const projectId = h.projectId as Id<"projects">;
  await as.mutation(api.analyticsCache.upsertStatsCache, { projectId, rangeDays: RANGE_DAYS, dailyCosts: [], modelCosts: [], refresh: "manual" });
  await as.mutation(api.analyticsCache.upsertRunSpanCache, { projectId, runId: "r1", runStatus: "completed", spans: [], refresh: "manual" });
  const calls = cacheCalls(h, viewer);
  expect((await calls.readStats())?.dailyCosts).toEqual(COSTS.dailyCosts);
  expect((await calls.readSpans())?.spans).toEqual([SPAN]);
});

test.each([
  ["someone from another workspace", { subject: "other", org_id: "org_2", org_role: "owner" }],
  // A removed teammate's token no longer carries the workspace.
  ["a removed teammate", { subject: "teammate" }],
  ["a signed-out caller", null],
])("%s is refused by every cache call, also when data is cached", async (_name, identity) => {
  const h = await setup();
  const creator = cacheCalls(h, { subject: "owner", org_id: "org", org_role: "owner" });
  await creator.saveStats();
  await creator.saveSpans();
  for (const call of Object.values(cacheCalls(h, identity))) {
    await expect(call()).rejects.toThrow(identity ? "Project not found or access denied" : "Not authenticated");
  }
});
