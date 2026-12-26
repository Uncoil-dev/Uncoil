import { convexTest } from "convex-test";
import { getDocumentSize } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { metricAt, topRunIdsAt } from "./alertMetrics";
import { BACKFILL_PAGE, FOLD_DELAY_MS, KEEP_MS, MAX_CATCH_UP_PAGES, MAX_READ_BYTES, MAX_READ_ROWS_WITH_DURATIONS, ROW_MS, loadStats, minutesFromRuns } from "./alertStats";
import * as alertStats from "./alertStats";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const MINUTE = 60_000;
type Metric = Doc<"alertRules">["metric"];

beforeEach(() => {
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "secret");
  vi.useFakeTimers({ now: Date.parse("2026-01-01T10:02:30.000Z") });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function setup(rule?: { metric: Metric; threshold: number; windowMinutes?: number; environment?: string; minRuns?: number }) {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const }));
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  if (rule) await owner.mutation(api.alertRules.create, { projectId, name: "Rule", windowMinutes: 60, ...rule, emailTo: ["me@example.com"] });
  const backfill = async () => { while (!(await t.mutation(internal.alertStats.backfillStep, { projectId })).done); };
  await backfill();
  let count = 0;
  /** One step that started `ago` minutes ago, as the web app reports it. */
  const step = (runId: string, spanType: string, ago: number, more: { costUsd?: number; latencyMs?: number; stepFailed?: boolean; closesRun?: boolean; environment?: string; spanId?: string } = {}) =>
    t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret: "secret", projectId, runId, spanType, costUsd: 0, spanId: `s${++count}`, createdAt: new Date(Date.now() - ago * MINUTE).toISOString(), ...more });
  /** The real scheduled check. Returns how many alerts exist after it. */
  const check = async () => {
    vi.advanceTimersByTime(FOLD_DELAY_MS + 1_000);
    await t.action(internal.alertRules.checkAll, {});
    return (await t.run((ctx) => ctx.db.query("alerts").collect())).length;
  };
  const lastValue = async () => (await t.run((ctx) => ctx.db.query("alertRules").first()))?.lastValue;
  const fold = async () => {
    vi.advanceTimersByTime(FOLD_DELAY_MS + 1_000);
    while (!(await t.mutation(internal.alertStats.foldStep, { projectId })).done);
  };
  const stats = () => t.run(async (ctx) => (await loadStats(ctx, projectId, 0, { durationsFrom: 0, tops: true, environments: ["production", "staging"] })).minutes);
  return { t, projectId, owner, step, check, lastValue, stats, fold };
}

describe("a rule counts everything its text says, once", () => {
  test("a tool step that fails without ending the run is a failed step", async () => {
    const { step, check, lastValue } = await setup({ metric: "failed_steps", threshold: 0 });
    await step("a", "tool_call", 5, { stepFailed: true });
    await step("a", "run_end", 6, { latencyMs: 2 * MINUTE });
    expect(await check()).toBe(1);
    expect(await lastValue()).toBe(1);
    expect(await check()).toBe(1);
  });

  test("the step that closes a failed run does not count the failure inside it again, in any order", async () => {
    for (const order of [["tool", "root"], ["root", "tool"]]) {
      const { step, check, lastValue } = await setup({ metric: "failed_steps", threshold: 0 });
      for (const name of order) await (name === "tool" ? step("a", "tool_call", 5, { stepFailed: true }) : step("a", "error", 6, { stepFailed: true, closesRun: true, latencyMs: 2 * MINUTE }));
      await check();
      expect(await lastValue()).toBe(1);
    }
    const alone = await setup({ metric: "failed_steps", threshold: 0 });
    await alone.step("a", "error", 5, { closesRun: true });
    await alone.check();
    expect(await alone.lastValue()).toBe(1);
  });

  test("a run that lasted longer than the window counts for speed when it finishes", async () => {
    const { step, check, lastValue } = await setup({ metric: "slow_p95_seconds", threshold: 20 });
    await step("a", "tool_call", 90);
    await step("a", "run_end", 90, { latencyMs: 88 * MINUTE });
    expect(await check()).toBe(1);
    expect(await lastValue()).toBe(88 * 60);
  });

  test("a cancelled run says nothing about speed", async () => {
    const { owner, projectId, step, check } = await setup({ metric: "slow_p95_seconds", threshold: 20 });
    await step("a", "tool_call", 90);
    await owner.mutation(api.agentRuns.cancelRun, { projectId, runId: "a" });
    expect(await check()).toBe(0);
  });

  test("cost, failed steps and step counts of a long run count when they happen", async () => {
    const cost = await setup({ metric: "cost_usd", threshold: 1 });
    await cost.step("a", "llm_call", 90, { costUsd: 7 });
    expect(await cost.check()).toBe(0);
    await cost.step("a", "llm_call", 2, { costUsd: 50 });
    expect(await cost.check()).toBe(1);
    expect(await cost.lastValue()).toBe(50);

    const steps = await setup({ metric: "max_steps_per_run", threshold: 3 });
    for (const ago of [90, 80, 70, 65, 1]) await steps.step("a", "llm_call", ago);
    expect(await steps.check()).toBe(1);
    expect(await steps.lastValue()).toBe(5);

    const failed = await setup({ metric: "failed_steps", threshold: 0 });
    await failed.step("a", "llm_call", 90);
    await failed.step("a", "error", 2);
    expect(await failed.check()).toBe(1);
  });

  test("spend under a cent counts", async () => {
    const { step, check } = await setup({ metric: "cost_change_pct", threshold: 50 });
    await step("a", "llm_call", 90, { costUsd: 0.004 });
    await step("b", "llm_call", 10, { costUsd: 0.4 });
    expect(await check()).toBe(1);
  });

  test("failures jump compared to the hour before", async () => {
    const { step, check, lastValue } = await setup({ metric: "failed_runs_change_pct", threshold: 50 });
    await step("a", "error", 90);
    for (const id of ["b", "c", "d"]) await step(id, "error", 10);
    expect(await check()).toBe(1);
    expect(await lastValue()).toBe(200);
  });

  test("silence opens one alert and the next run closes it", async () => {
    const { t, step, check } = await setup({ metric: "minutes_without_runs", threshold: 30, windowMinutes: 1440 });
    await step("a", "run_end", 20);
    expect(await check()).toBe(0);
    vi.advanceTimersByTime(12 * MINUTE);
    expect(await check()).toBe(1);
    await step("b", "run_end", 0);
    expect(await check()).toBe(1);
    expect((await t.run((ctx) => ctx.db.query("alerts").first()))?.state).toBe("resolved");
  });

  test("a failure that a retry saves within 90 seconds is not alerted, one that stays is", async () => {
    const { step, check } = await setup({ metric: "failed_runs", threshold: 0 });
    await step("a", "error", 0);
    vi.advanceTimersByTime(MINUTE);
    expect(await check()).toBe(0);
    await step("a", "run_end", 0);
    await step("b", "error", 0);
    vi.advanceTimersByTime(5 * MINUTE);
    expect(await check()).toBe(1);
  });

  test("an environment that arrives with the last step takes the whole run with it", async () => {
    const { step, check, lastValue, stats } = await setup({ metric: "cost_usd", threshold: 5, environment: "production" });
    await step("a", "llm_call", 10, { costUsd: 6 });
    await step("a", "tool_call", 9, { stepFailed: true });
    await step("a", "run_end", 10, { latencyMs: 5 * MINUTE, environment: "production" });
    expect(await check()).toBe(1);
    expect(await lastValue()).toBe(6);
    const minutes = await stats();
    expect(metricAt(minutes, "cost_usd", 60, Date.now())).toBe(6);
    expect(metricAt(minutes, "failed_steps", 60, Date.now())).toBe(1);
    expect(metricAt(minutes, "failed_steps", 60, Date.now(), "production")).toBe(1);
  });
});

test("counters written live equal counters built from the stored runs, whatever order steps arrive in", async () => {
  const { t, step, stats, fold } = await setup();
  let seed = 7;
  const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 400; i += 1) {
    const type = ["llm_call", "tool_call", "error", "run_end"][random(4)];
    await step(`r${random(40)}`, type, random(180), { latencyMs: random(20) * MINUTE, costUsd: random(5) / 10, stepFailed: random(5) === 0, closesRun: type === "error" && random(2) === 0, environment: [undefined, "production"][random(2)] });
  }
  // Read with the steps still waiting and again with all of them added up.
  const waiting = await stats();
  await fold();
  const live = await stats();
  expect(await t.run((ctx) => ctx.db.query("alertEvents").collect())).toEqual([]);
  for (const metric of ["failed_runs", "failed_steps", "cost_usd", "slow_p95_seconds", "max_steps_per_run"] as const) expect(metricAt(waiting, metric, 1440, Date.now())).toBeCloseTo(metricAt(live, metric, 1440, Date.now()), 6);
  const rebuilt = minutesFromRuns(await t.run((ctx) => ctx.db.query("agentRuns").collect()), Date.now());
  const now = Date.now();
  for (const environment of [undefined, "production"]) {
    // Starts, failures and durations match minute by minute.
    const shape = (minutes: typeof live) => minutes.filter((m) => !environment || m.environment === environment).filter((m) => m.runs || m.failedRuns || Object.keys(m.durations ?? {}).length).map((m) => [m.at, m.environment, m.runs, m.failedRuns, m.durations ?? {}]);
    expect(shape(live)).toEqual(shape(rebuilt));
    // Steps are placed when they happened, so only their totals can match.
    for (const metric of ["cost_usd", "failed_steps", "max_steps_per_run"] as const) expect(metricAt(live, metric, 1440, now, environment)).toBeCloseTo(metricAt(rebuilt, metric, 1440, now, environment), 6);
  }
});

test("steps that arrive in one group count as they do one by one", async () => {
  const { t, projectId, check, lastValue, stats } = await setup({ metric: "failed_steps", threshold: 0 });
  const steps = [{ spanId: "tool", spanType: "tool_call", stepFailed: true }, { spanId: "model", spanType: "llm_call", costUnknown: true }, { spanId: "root", spanType: "error", stepFailed: true, closesRun: true }];
  await t.mutation(api.agentRuns.upsertRunsFromSpans, { serverSecret: "secret", steps: steps.map((step) => ({ ...step, projectId, runId: "a", costUsd: 0, createdAt: new Date(Date.now() - 5 * MINUTE).toISOString() })) });
  expect(await check()).toBe(1);
  expect(await lastValue()).toBe(1);
  expect((await stats()).reduce((sum, minute) => sum + minute.failedRuns, 0)).toBe(1);
  expect((await t.run((ctx) => ctx.db.query("spendDays").collect())).map((day) => day.unknownSteps)).toEqual([1]);
});

test("a step that arrives twice counts once", async () => {
  const { step, stats } = await setup();
  for (let i = 0; i < 2; i += 1) await step("a", "error", 5, { spanId: "same", costUsd: 1 });
  expect(metricAt(await stats(), "failed_steps", 60, Date.now())).toBe(1);
  expect(metricAt(await stats(), "cost_usd", 60, Date.now())).toBe(1);
});

test("failures behind thousands of newer runs fire, and stored runs are counted once while new ones arrive", async () => {
  const { t, projectId, step, check, lastValue, owner } = await setup({ metric: "failed_runs", threshold: 4 });
  await t.run(async (ctx) => {
    for (const row of await ctx.db.query("alertStatsState").collect()) await ctx.db.delete(row._id);
    for (let i = 0; i < BACKFILL_PAGE * 2 + 500; i += 1) {
      const startedAt = new Date(Date.now() - 30 * MINUTE + i).toISOString();
      await ctx.db.insert("agentRuns", { runId: `r${i}`, projectId, status: i < 5 || i === BACKFILL_PAGE + 1 ? "failed" : "completed", spanCount: 1, totalCostUsd: 0, startedAt, createdAt: startedAt });
    }
  });
  await t.mutation(internal.alertStats.backfillStep, { projectId });
  await t.mutation(internal.alertStats.backfillStep, { projectId });
  // Counting is halfway: one run it has passed and one it has not both change, and a new one fails.
  await step("r0", "run_end", 5);
  await step(`r${BACKFILL_PAGE + 1}`, "run_end", 5);
  await step("new", "error", 5);
  expect(await check()).toBe(1);
  expect(await lastValue()).toBe(5);
  const preview = await owner.query(api.alertRules.preview, { projectId, metric: "failed_runs", threshold: 4, windowMinutes: 60 });
  expect(preview).toMatchObject({ peak: 5, truncated: false, runs: BACKFILL_PAGE * 2 + 501 });
});

test("the alert names the worst runs and leaves out one that has recovered", async () => {
  const { t, step, stats } = await setup({ metric: "failed_runs", threshold: 0 });
  await step("old", "error", 20);
  await step("saved", "error", 10);
  await step("saved", "run_end", 9);
  expect(topRunIdsAt(await stats(), "failed_runs", 60, Date.now())).toEqual(["old"]);
  const ruleId = (await t.run((ctx) => ctx.db.query("alertRules").first()))!._id;
  expect(await t.query(internal.alertRules.runsBehind, { ruleId })).toEqual([{ runId: "old", costUsd: 0, status: "failed" }]);
});

test("counters older than any rule needs are deleted, and old history is not counted", async () => {
  const { t, step, stats, fold } = await setup();
  await step("a", "run_end", 5, { costUsd: 1 });
  await step("imported", "error", KEEP_MS / MINUTE + 10);
  expect((await stats()).reduce((sum, minute) => sum + minute.runs, 0)).toBe(1);
  await fold();
  expect(await t.mutation(internal.alertStats.pruneOld, {})).toBe(0);
  vi.advanceTimersByTime(KEEP_MS + 10 * MINUTE);
  expect(await t.mutation(internal.alertStats.pruneOld, {})).toBe(1);
  expect(await stats()).toEqual([]);
});

test("a project without alert rules keeps no counters, and its first rule sees the runs from before", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const }));
  const fail = (runId: string) => t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret: "secret", projectId, runId, spanType: "error", costUsd: 0, createdAt: new Date(Date.now() - 5 * MINUTE).toISOString() });
  await fail("a");
  expect(await t.run((ctx) => ctx.db.query("alertEvents").collect())).toEqual([]);
  const ruleId = await t.withIdentity({ subject: "owner", orgId: "org" }).mutation(api.alertRules.create, { projectId, name: "Rule", metric: "failed_runs", threshold: 9, windowMinutes: 60, emailTo: ["me@example.com"] });
  await t.action(internal.alertRules.checkAll, {});
  await fail("b");
  vi.advanceTimersByTime(FOLD_DELAY_MS + 1_000);
  await t.action(internal.alertRules.checkAll, {});
  expect((await t.run((ctx) => ctx.db.get(ruleId)))?.lastValue).toBe(2);
});

test("events of a project whose rules are paused are added up once a day", async () => {
  const { t, owner, step, stats } = await setup({ metric: "failed_runs", threshold: 0 });
  const rule = (await t.run((ctx) => ctx.db.query("alertRules").first()))!;
  await owner.mutation(api.alertRules.setEnabled, { ruleId: rule._id, enabled: false });
  await step("a", "error", 5);
  vi.advanceTimersByTime(FOLD_DELAY_MS + 1_000);
  await t.action(internal.alertStats.foldAll, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run((ctx) => ctx.db.query("alertEvents").collect())).toEqual([]);
  expect(metricAt(await stats(), "failed_runs", 60, Date.now())).toBe(1);
});

test("one project that cannot be added up does not stop the ones after it", async () => {
  const { t, projectId, step } = await setup({ metric: "failed_runs", threshold: 0 });
  const other = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org", clerkUserId: "owner" }));
  while (!(await t.mutation(internal.alertStats.backfillStep, { projectId: other })).done);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  // Two rows for the same five minutes, which the counters never hold themselves, make the first project's step throw.
  await step("a", "error", 5);
  await t.run(async (ctx) => {
    const { changes } = (await ctx.db.query("alertEvents").first())!;
    const row = { projectId, environment: "", start: Math.floor(changes[0].at / ROW_MS) * ROW_MS, minutes: [], top: { failedRuns: [], failedSteps: [], cost: [], steps: [] } };
    await ctx.db.insert("alertStats", row);
    await ctx.db.insert("alertStats", row);
    await ctx.db.insert("alertEvents", { projectId: other, changes });
  });
  vi.advanceTimersByTime(FOLD_DELAY_MS + 1_000);
  await t.action(internal.alertStats.foldAll, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers).catch(() => {});
  expect((await t.run((ctx) => ctx.db.query("alertEvents").collect())).map((event) => event.projectId)).toEqual([projectId]);
  expect(errors).toHaveBeenCalled();
  errors.mockRestore();
});

test("a large backlog is added up over several checks, and is not judged while part of a window is missing", async () => {
  const { t, owner, projectId, check, lastValue } = await setup({ metric: "cost_change_pct", threshold: 50, windowMinutes: 10 });
  await owner.mutation(api.alertRules.create, { projectId, name: "Total", metric: "cost_usd", threshold: 1, windowMinutes: 60, emailTo: ["me@example.com"] });
  // The same spend every minute for almost two hours, 10,000 steps more than one check adds up.
  const waiting = MAX_CATCH_UP_PAGES * 1_000 + 10_000;
  const from = Date.now() - 105 * MINUTE;
  await t.run(async (ctx) => {
    for (let i = 0; i < waiting; i++) await ctx.db.insert("alertEvents", { projectId, changes: [{ environment: "", at: from + (i / waiting) * 105 * MINUTE, runId: "r".repeat(250), costUsd: 0.01 }] });
  });
  const alerts = () => t.run(async (ctx) => (await ctx.db.query("alerts").collect()).map((alert) => alert.type));
  await check();
  expect(await alerts()).toEqual(["cost_usd"]);
  expect(await lastValue()).toBeUndefined();
  expect(await t.run(async (ctx) => (await ctx.db.query("alertEvents").collect()).length)).toBe(10_000);
  await check();
  expect(await alerts()).toEqual(["cost_usd"]);
  expect(Math.abs((await lastValue())!)).toBeLessThan(20);
}, 60_000);

test("a project with many environments never reads more rows than its limit", async () => {
  const { t, projectId } = await setup({ metric: "slow_p95_seconds", threshold: 20 });
  const now = Date.now();
  await t.run(async (ctx) => {
    for (let i = 0; i < MAX_READ_ROWS_WITH_DURATIONS / 2 + 1; i++) {
      const row = { projectId, environment: `e${i % 10}`, start: (Math.floor(now / ROW_MS) - Math.floor(i / 10)) * ROW_MS };
      await ctx.db.insert("alertStats", { ...row, minutes: [{ m: 0, runs: 1, failedRuns: 0, failedSteps: 0, costUsd: 0, maxSteps: 1 }], top: { failedRuns: [], failedSteps: [], cost: [], steps: [] } });
      await ctx.db.insert("alertDurations", { ...row, minutes: [{ m: 0, counts: { "1000": 1 } }] });
    }
  });
  const stats = await t.run((ctx) => loadStats(ctx, projectId, 0, { durationsFrom: 0, environments: Array.from({ length: 10 }, (_, i) => `e${i}`) }));
  expect(stats.minutes).toHaveLength(MAX_READ_ROWS_WITH_DURATIONS / 2);
  expect(stats.completeSince).toBeGreaterThan(0);
}, 30_000);

test("a very busy project never makes one read take more than its limit", async () => {
  const { t, projectId, owner } = await setup({ metric: "slow_p95_seconds", threshold: 20 });
  const now = Date.now();
  // Rows as heavy as a project with many different durations and long run ids makes them.
  const rows = await t.run(async (ctx) => {
    const top = ["a", "b", "c"].map((name, n) => ({ runId: name.repeat(500), n }));
    const counts = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [String(1_000 + i * 250), 1]));
    for (let i = 0; i < 1_500; i++) {
      const row = { projectId, environment: "production", start: Math.floor(now / ROW_MS - i) * ROW_MS };
      await ctx.db.insert("alertStats", { ...row, minutes: [{ m: 0, runs: 60, failedRuns: 1, failedSteps: 1, costUsd: 0.5, maxSteps: 9 }], top: { failedRuns: top, failedSteps: top, cost: top, steps: top } });
      await ctx.db.insert("alertDurations", { ...row, minutes: [0, 1, 2, 3, 4].map((m) => ({ m, counts })) });
    }
    return [...(await ctx.db.query("alertStats").collect()), ...(await ctx.db.query("alertDurations").collect())];
  });
  expect(rows.reduce((sum, row) => sum + getDocumentSize(row), 0)).toBeGreaterThan(16 * 1024 * 1024);
  const read = await t.run(async (ctx) => {
    let bytes = 0;
    const counted = <T extends object>(source: T): T => new Proxy(source, {
      get(target, key) {
        if (key === Symbol.asyncIterator) return async function* () { for await (const row of target as unknown as AsyncIterable<Doc<"alertStats">>) { bytes += getDocumentSize(row); yield row; } };
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? (...args: unknown[]) => { const result = value.apply(target, args); return result && typeof result === "object" && !(result instanceof Promise) ? counted(result) : result; } : value;
      },
    });
    const stats = await loadStats({ ...ctx, db: counted(ctx.db) }, projectId, now - KEEP_MS, { durationsFrom: 0, environments: [] });
    return { bytes, stats };
  });
  expect(read.bytes).toBeGreaterThan(MAX_READ_BYTES / 2);
  expect(read.bytes).toBeLessThan(MAX_READ_BYTES + 100_000);
  expect(read.stats.completeSince).toBeGreaterThan(now - KEEP_MS);
  expect((await owner.query(api.alertRules.preview, { projectId, metric: "slow_p95_seconds", threshold: 20, windowMinutes: 60 }))?.truncated).toBe(true);
}, 30_000);

test("a duration that changes counts once, before and after the waiting steps are added up", async () => {
  const { step, stats, fold } = await setup({ metric: "slow_p95_seconds", threshold: 20 });
  const durations = async () => (await stats()).flatMap((minute) => Object.entries(minute.durations ?? {}));
  await step("a", "error", 3, { latencyMs: 40_000 });
  await fold();
  await step("a", "run_end", 3, { latencyMs: 90_000 });
  const waiting = await durations();
  await fold();
  expect(waiting).toHaveLength(1);
  expect(await durations()).toEqual(waiting);
});

test("the preview sees every waiting step of a project whose rules are paused, or says since when", async () => {
  const { t, projectId, owner } = await setup({ metric: "cost_usd", threshold: 10 });
  await t.run(async (ctx) => { await ctx.db.patch((await ctx.db.query("alertRules").first())!._id, { enabled: false }); });
  const wait = (count: number, costUsd: number) => t.run(async (ctx) => {
    for (let i = 0; i < count; i++) await ctx.db.insert("alertEvents", { projectId, changes: [{ environment: "", at: Date.now(), runId: `r${i}`, runs: 1, costUsd }] });
  });
  const preview = () => owner.query(api.alertRules.preview, { projectId, metric: "cost_usd", threshold: 10, windowMinutes: 60 });
  await wait(1_200, 0);
  await wait(1, 50);
  expect(await preview()).toMatchObject({ runs: 1_201, fires: 1, truncated: false });
  await wait(12_000, 0);
  expect((await preview())?.truncated).toBe(true);
});

test("one-day rules are judged in a project with many environments, and the page shows no value from a window read in part", async () => {
  const { t, projectId, owner, check } = await setup({ metric: "cost_change_pct", threshold: 50, windowMinutes: 1_440 });
  await owner.mutation(api.alertRules.create, { projectId, name: "Slow", metric: "slow_p95_seconds", threshold: 20, windowMinutes: 60, emailTo: ["me@example.com"] });
  // Fourteen environments with a run every five minutes for four days. Spend is level, then ten times as high.
  const fill = (now: number, costUsd: (ago: number) => number) => t.run(async (ctx) => {
    for (const table of ["alertStats", "alertDurations"] as const) for (const row of await ctx.db.query(table).collect()) await ctx.db.delete(row._id);
    for (let i = 0; i < 4 * 288; i++) for (let e = 0; e < 14; e++) {
      const row = { projectId, environment: `e${e}`, start: (Math.floor(now / ROW_MS) - i) * ROW_MS };
      await ctx.db.insert("alertStats", { ...row, minutes: [{ m: 0, runs: 1, failedRuns: 0, failedSteps: 0, costUsd: costUsd(i / 288), maxSteps: 1 }], top: { failedRuns: [], failedSteps: [], cost: [], steps: [] } });
      await ctx.db.insert("alertDurations", { ...row, minutes: [{ m: 0, counts: { "1000": 1 } }] });
    }
  });
  await fill(Date.now(), () => 1);
  expect(await check()).toBe(0);
  const page = (await owner.query(api.alertRules.overview, { projectId }))!.rules;
  expect(page.map((rule) => Math.abs(rule.value))).toEqual([expect.closeTo(0, -1), 1]);
  expect(Math.max(...page[0].series)).toBeLessThan(20);
  await fill(Date.now(), (ago) => (ago < 1 ? 10 : 1));
  expect(await check()).toBe(1);
}, 60_000);

test("a rule that cannot be read does not stop the rules after it", async () => {
  const { t, projectId, owner, check } = await setup();
  for (const environment of ["e0", "e1", "e2"]) await owner.mutation(api.alertRules.create, { projectId, name: environment, metric: "cost_change_pct", threshold: 50, windowMinutes: 1_440, environment, emailTo: ["me@example.com"] });
  // More rows than the shared read takes. Spend goes up tenfold on the last day.
  await t.run(async (ctx) => {
    for (let i = 0; i < 4 * 288; i++) for (let e = 0; e < 14; e++) await ctx.db.insert("alertStats", { projectId, environment: `e${e}`, start: (Math.floor(Date.now() / ROW_MS) - i) * ROW_MS, minutes: [{ m: 0, runs: 1, failedRuns: 0, failedSteps: 0, costUsd: i < 288 ? 10 : 1, maxSteps: 1 }], top: { failedRuns: [], failedSteps: [], cost: [], steps: [] } });
  });
  const real = alertStats.loadStats;
  const read = vi.spyOn(alertStats, "loadStats").mockImplementation((ctx, id, since, needs) => {
    if (needs.environments.join() === "e0") throw new Error("read limit");
    return real(ctx, id, since, needs);
  });
  expect(await check()).toBe(2);
  read.mockRestore();
  expect(await check()).toBe(3);
}, 60_000);

test("a run whose next try never came counts as failed when that is found out, and no more once it goes on", async () => {
  const { t, projectId, step, stats, fold } = await setup({ metric: "failed_runs", threshold: 0 });
  await t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret: "secret", projectId, runId: "a", spanType: "llm_call", costUsd: 0, spanId: "try-1", createdAt: new Date().toISOString(), stepFailed: true, nextTryExpected: true });
  const failed = async () => { await fold(); return (await stats()).filter((minute) => minute.failedRuns !== 0).map(({ at, failedRuns }) => ({ ago: Math.round((Date.now() - at) / MINUTE), failedRuns })); };
  const run = (await t.run((ctx) => ctx.db.query("agentRuns").first()))!;
  vi.advanceTimersByTime(60 * MINUTE);
  await t.mutation(internal.agentRuns.failIfNoNextTry, { runDocId: run._id, failedTryEndedAt: run.waitingForTry! });
  expect(await failed()).toEqual([{ ago: expect.any(Number), failedRuns: 1 }]);
  expect((await failed())[0].ago).toBeLessThan(3);
  await step("a", "llm_call", 0);
  expect(await failed()).toEqual([]);
  expect((await stats()).reduce((sum, minute) => sum + minute.failedSteps, 0)).toBe(1);
});

test("a five-minute window catches a step that arrives just after a check", async () => {
  vi.setSystemTime(Date.parse("2026-01-01T10:00:03.000Z") - FOLD_DELAY_MS - 1_000);
  const { step, check } = await setup({ metric: "cost_usd", threshold: 0, windowMinutes: 5 });
  expect(await check()).toBe(0);
  vi.setSystemTime(Date.parse("2026-01-01T10:00:08.000Z"));
  await step("a", "llm_call", 10 / 60, { costUsd: 1 });
  vi.setSystemTime(Date.parse("2026-01-01T10:05:03.000Z") - FOLD_DELAY_MS - 1_000);
  expect(await check()).toBe(1);
});

describe("a rule on answers that look wrong", () => {
  const flag = (t: Awaited<ReturnType<typeof setup>>["t"], projectId: Awaited<ReturnType<typeof setup>>["projectId"], ...runIds: string[]) =>
    t.mutation(api.agentRuns.markFlagged, { serverSecret: "secret", projectId, runIds });

  test("sends one alert when they start, none for each new one, and another after a quiet spell", async () => {
    const { t, projectId, step, check, lastValue, stats } = await setup({ metric: "flagged_runs", threshold: 0 });
    for (const run of ["a", "b", "c", "d"]) await step(run, "run_end", 3);
    expect(await check()).toBe(0);
    await flag(t, projectId, "a", "b");
    expect(await check()).toBe(1);
    expect(await lastValue()).toBe(2);
    // The five minutes were stored before any run was marked, so the list of marked runs starts out missing.
    expect(topRunIdsAt(await stats(), "flagged_runs", 60, Date.now()).sort()).toEqual(["a", "b"]);
    await flag(t, projectId, "a", "c", "not-stored");
    expect(await check()).toBe(1);
    expect(await lastValue()).toBe(3);
    vi.advanceTimersByTime(3 * 60 * MINUTE);
    expect(await check()).toBe(1);
    await step("e", "run_end", 1);
    await flag(t, projectId, "e");
    expect(await check()).toBe(2);
    const alerts = await t.run((ctx) => ctx.db.query("alerts").collect());
    expect(alerts.map((alert) => alert.message)).toEqual(["Rule: 2 answers look wrong in the last hour (limit 0).", "Rule: 1 answer looks wrong in the last hour (limit 0)."]);
  });

  test("runs from long ago that are marked now set nothing off, but show in the preview", async () => {
    const { t, projectId, owner, step, check } = await setup({ metric: "flagged_runs", threshold: 0 });
    await step("old", "run_end", 5 * 60);
    await flag(t, projectId, "old");
    expect(await check()).toBe(0);
    expect(await owner.query(api.alertRules.preview, { projectId, metric: "flagged_runs", threshold: 0, windowMinutes: 60 })).toMatchObject({ fires: 1, peak: 1 });
  });

  test("runs marked before the project had a rule are counted when its counters are built, and the caller must be the server", async () => {
    const { t, projectId, step, stats } = await setup();
    await t.run(async (ctx) => { for (const row of await ctx.db.query("alertStatsState").collect()) await ctx.db.delete(row._id); });
    await step("a", "run_end", 2);
    await flag(t, projectId, "a");
    while (!(await t.mutation(internal.alertStats.backfillStep, { projectId })).done);
    expect(metricAt(await stats(), "flagged_runs", 60, Date.now())).toBe(1);
    await expect(t.mutation(api.agentRuns.markFlagged, { serverSecret: "wrong", projectId, runIds: ["a"] })).rejects.toThrow();
  });
});
