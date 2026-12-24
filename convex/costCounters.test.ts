import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const serverSecret = "server-secret-for-tests";
process.env.EVALUATION_INTERNAL_SECRET = serverSecret;

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", {
      name: "Test",
      clerkOrgId: "org",
      clerkUserId: "owner",
    }),
  );
  return { t, projectId };
}

type Harness = Awaited<ReturnType<typeof setup>>["t"];

function readCounters(t: Harness, projectId: Id<"projects">) {
  return t.run((ctx) =>
    ctx.db
      .query("costCounters")
      .withIndex("by_projectId_and_period", (q) => q.eq("projectId", projectId))
      .collect(),
  );
}

test("first increment creates the counter and returns the new total", async () => {
  const { t, projectId } = await setup();
  const period = "day:2025-01-15";

  const result = await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
    period,
    incrementUsd: 0.25,
    maxCost: 1,
  });

  expect(result).toEqual({ allowed: true, currentCost: 0.25 });
  const rows = await readCounters(t, projectId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ period, costUsd: 0.25 });
});

test("later increments accumulate on the same counter", async () => {
  const { t, projectId } = await setup();
  const args = { serverSecret, projectId, period: "day:2025-01-15", maxCost: 1 };

  await t.mutation(api.costCounters.checkAndIncrementCost, {
    ...args,
    incrementUsd: 0.25,
  });
  const result = await t.mutation(api.costCounters.checkAndIncrementCost, {
    ...args,
    incrementUsd: 0.5,
  });

  expect(result).toEqual({ allowed: true, currentCost: 0.75 });
  expect(await readCounters(t, projectId)).toHaveLength(1);
});

test("an increment that would exceed maxCost is rejected without writing", async () => {
  const { t, projectId } = await setup();
  const period = "day:2025-01-15";
  await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
    period,
    incrementUsd: 0.75,
    maxCost: 1,
  });
  const before = await readCounters(t, projectId);

  const result = await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
    period,
    incrementUsd: 0.5,
    maxCost: 1,
  });

  expect(result).toEqual({ allowed: false, currentCost: 0.75 });
  expect(await readCounters(t, projectId)).toEqual(before);
});

test("a rejected first increment does not create a counter", async () => {
  const { t, projectId } = await setup();

  const result = await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
    period: "day:2025-01-15",
    incrementUsd: 2,
    maxCost: 1,
  });

  expect(result).toEqual({ allowed: false, currentCost: 0 });
  expect(await readCounters(t, projectId)).toEqual([]);
});

test("an increment that lands exactly on maxCost is allowed", async () => {
  const { t, projectId } = await setup();

  const result = await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
    period: "day:2025-01-15",
    incrementUsd: 1,
    maxCost: 1,
  });

  expect(result).toEqual({ allowed: true, currentCost: 1 });
});

test("recordCost adds to every period, past any earlier total", async () => {
  const { t, projectId } = await setup();
  const record = (periods: string[], costUsd: number) =>
    t.mutation(api.costCounters.recordCost, { serverSecret, projectId, periods, costUsd });

  await record(["run:a"], 0.5);
  await record(["run:a", "day:2025-01-15"], 20);

  const rows = await readCounters(t, projectId);
  expect(Object.fromEntries(rows.map((row) => [row.period, row.costUsd]))).toEqual({ "run:a": 20.5, "day:2025-01-15": 20 });
});

test("recordCost refuses a caller without the server secret", async () => {
  const { t, projectId } = await setup();
  await expect(
    t.mutation(api.costCounters.recordCost, { serverSecret: "wrong", projectId, periods: ["run:a"], costUsd: 1 }),
  ).rejects.toThrow();
  expect(await readCounters(t, projectId)).toEqual([]);
});

test("getCostCounter returns 0 for an unknown period and the total for a known one", async () => {
  const { t, projectId } = await setup();
  await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
    period: "day:2025-01-15",
    incrementUsd: 0.4,
    maxCost: 1,
  });

  expect(
    await t.query(api.costCounters.getCostCounter, {
    serverSecret,
    projectId,
      period: "day:2030-12-31",
    }),
  ).toBe(0);
  expect(
    await t.query(api.costCounters.getCostCounter, {
    serverSecret,
    projectId,
      period: "day:2025-01-15",
    }),
  ).toBe(0.4);
});

test("resetDailyCostCounter zeroes only the matching day counter", async () => {
  const { t, projectId } = await setup();
  for (const period of ["day:2025-01-15", "day:2025-01-16"]) {
    await t.mutation(api.costCounters.checkAndIncrementCost, {
    serverSecret,
    projectId,
      period,
      incrementUsd: 0.6,
      maxCost: 1,
    });
  }

  await t.mutation(api.costCounters.resetDailyCostCounter, {
    serverSecret,
    projectId,
    day: "2025-01-15",
  });

  const read = (period: string) =>
    t.query(api.costCounters.getCostCounter, { serverSecret, projectId, period });
  expect(await read("day:2025-01-15")).toBe(0);
  expect(await read("day:2025-01-16")).toBe(0.6);
});

test("resetDailyCostCounter is a no-op when no counter exists", async () => {
  const { t, projectId } = await setup();

  await t.mutation(api.costCounters.resetDailyCostCounter, {
    serverSecret,
    projectId,
    day: "2025-01-15",
  });

  expect(await readCounters(t, projectId)).toEqual([]);
});

afterEach(() => {
  vi.useRealTimers();
});

const DAY_MS = 24 * 60 * 60 * 1000;

function insertCounter(t: Harness, projectId: Id<"projects">, period: string, updatedAt: number) {
  return t.run((ctx) => ctx.db.insert("costCounters", { projectId, period, costUsd: 1, updatedAt }));
}

test("pruneOld removes counters untouched for over 30 days and keeps recent ones", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T00:00:00Z"));
  const { t, projectId } = await setup();
  const now = Date.now();
  await insertCounter(t, projectId, "day:2026-01-01", now - 31 * DAY_MS);
  await insertCounter(t, projectId, "run:old", now - 45 * DAY_MS);
  await insertCounter(t, projectId, "day:2026-02-01", now - 29 * DAY_MS);
  await insertCounter(t, projectId, "day:2026-03-01", now);

  expect(await t.mutation(internal.costCounters.pruneOld, {})).toBe(2);
  const periods = (await readCounters(t, projectId)).map((row) => row.period).sort();
  expect(periods).toEqual(["day:2026-02-01", "day:2026-03-01"]);
});

test("pruneOld deletes in batches and schedules itself until none are left", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T00:00:00Z"));
  const { t, projectId } = await setup();
  const old = Date.now() - 60 * DAY_MS;
  await t.run(async (ctx) => {
    for (let i = 0; i < 205; i++) {
      await ctx.db.insert("costCounters", { projectId, period: `run:${i}`, costUsd: 1, updatedAt: old });
    }
  });

  expect(await t.mutation(internal.costCounters.pruneOld, {})).toBe(200);
  expect(await readCounters(t, projectId)).toHaveLength(5);

  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await readCounters(t, projectId)).toEqual([]);
});

test("calls without the server secret are refused and change nothing", async () => {
  const { t, projectId } = await setup();
  const args = { projectId, period: "day:2025-01-15" };

  await expect(
    t.mutation(api.costCounters.checkAndIncrementCost, { ...args, serverSecret: "wrong", incrementUsd: 1, maxCost: 5 }),
  ).rejects.toThrow("Unauthorized");
  await expect(t.query(api.costCounters.getCostCounter, { ...args, serverSecret: "" })).rejects.toThrow("Unauthorized");
  await expect(
    t.mutation(api.costCounters.resetDailyCostCounter, { projectId, day: "2025-01-15", serverSecret: "wrong" }),
  ).rejects.toThrow("Unauthorized");
  expect(await readCounters(t, projectId)).toHaveLength(0);
});
