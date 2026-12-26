import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");
async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", {
      name: "Test",
      clerkOrgId: "org",
      clerkUserId: "owner",
    }),
  );
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const settings = async () =>
    t.run((ctx) =>
      ctx.db
        .query("weeklySummaries")
        .withIndex("by_projectId", (q) => q.eq("projectId", projectId))
        .unique(),
    );
  return { t, projectId, owner, settings };
}

test("save lowercases, trims and dedupes emails and caps them at 10", async () => {
  const { owner, projectId, settings } = await setup();
  await owner.mutation(api.weeklySummary.save, {
    projectId,
    enabled: true,
    emailTo: ["  Ada@Example.com ", "ada@example.com", "", "   "],
  });
  expect((await settings())?.emailTo).toEqual(["ada@example.com"]);

  const many = Array.from({ length: 15 }, (_, i) => `person${i}@example.com`);
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: many });
  expect((await settings())?.emailTo).toEqual(many.slice(0, 10));
});

test("save rejects an invalid address and stores nothing", async () => {
  const { owner, projectId, settings } = await setup();
  await expect(
    owner.mutation(api.weeklySummary.save, {
      projectId,
      enabled: false,
      emailTo: ["ok@example.com", "not-an-email"],
    }),
  ).rejects.toThrow("One of the email addresses isn't valid");
  expect(await settings()).toBeNull();
});

test("enabling needs an email address or a Slack link", async () => {
  const { owner, projectId, settings } = await setup();
  await expect(
    owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: [] }),
  ).rejects.toThrow("Add an email address or a Slack link first");
  expect(await settings()).toBeNull();

  await owner.mutation(api.weeklySummary.save, { projectId, enabled: false, emailTo: [] });
  expect((await settings())?.enabled).toBe(false);

  await owner.mutation(api.weeklySummary.save, {
    projectId,
    enabled: true,
    emailTo: [],
    slackUrl: "https://hooks.slack.com/services/T000/B000/placeholder",
  });
  expect((await settings())?.enabled).toBe(true);
});

test("claimWeek succeeds once per week key and never for a disabled summary", async () => {
  const { t, owner, projectId, settings } = await setup();
  await owner.mutation(api.weeklySummary.save, {
    projectId,
    enabled: true,
    emailTo: ["ada@example.com"],
  });
  const summaryId = (await settings())!._id;
  const claim = (weekKey: string) =>
    t.mutation(internal.weeklySummary.claimWeek, { summaryId, weekKey });

  expect(await claim("2026-11-23")).toBe(true);
  expect(await claim("2026-11-23")).toBe(false);
  expect((await settings())?.lastSentWeek).toBe("2026-11-23");
  expect(await claim("2026-11-30")).toBe(true);

  await owner.mutation(api.weeklySummary.save, {
    projectId,
    enabled: false,
    emailTo: ["ada@example.com"],
  });
  expect(await claim("2026-12-07")).toBe(false);
  expect((await settings())?.lastSentWeek).toBe("2026-11-30");
});

test("a summary is due only on its chosen day and hour, Monday 08:00 by default", async () => {
  const { t, owner, projectId, settings } = await setup();
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["ada@example.com"] });
  const due = (day: number, hour: number) => t.query(internal.weeklySummary.dueIds, { day, hour });
  const id = (await settings())!._id;
  expect(await due(0, 8)).toEqual([id]);
  expect(await due(2, 17)).toEqual([]);

  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["ada@example.com"], sendDay: 2, sendHour: 17 });
  expect(await due(2, 17)).toEqual([id]);
  expect(await due(0, 8)).toEqual([]);
  expect(await owner.query(api.weeklySummary.get, { projectId })).toMatchObject({ sendDay: 2, sendHour: 17 });
});

test("save rejects a day or hour that does not exist", async () => {
  const { owner, projectId } = await setup();
  const base = { projectId, enabled: false, emailTo: [] };
  await expect(owner.mutation(api.weeklySummary.save, { ...base, sendDay: 7 })).rejects.toThrow("Pick a day of the week");
  await expect(owner.mutation(api.weeklySummary.save, { ...base, sendHour: 24 })).rejects.toThrow("Pick an hour");
});

afterEach(() => vi.useRealTimers());

test("a monthly budget line counts spend from the whole month, not only the last two weeks", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 10, 2, 12));
  const { t, projectId, owner } = await setup();
  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { projectId, runId: "early", status: "completed", spanCount: 1, totalCostUsd: 80, startedAt: new Date().toISOString() });
    await ctx.db.insert("costBudgets", { projectId, name: "Monthly", period: "month", limitUsd: 100, warnAtPercent: 80, emailTo: [], enabled: true, createdBy: "owner", createdAt: Date.now(), updatedAt: Date.now() });
  });
  vi.setSystemTime(Date.UTC(2026, 10, 22, 12));
  const summary = await owner.query(api.weeklySummary.get, { projectId });
  expect(summary?.preview.lines).toContain('Budget "Monthly": $80.00 of $100 this month');
});

test("the preview reads back to the 1st only for a monthly budget that has no daily totals yet", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 0, 5, 12));
  const { t, projectId, owner } = await setup();
  const add = (count: number, runId: string) => t.run(async (ctx) => {
    for (let i = 0; i < count; i++) await ctx.db.insert("agentRuns", { projectId, runId: `${runId}-${i}`, status: "completed", spanCount: 1, totalCostUsd: 1, startedAt: new Date().toISOString(), createdAt: new Date().toISOString() });
  });
  await add(3_000, "early");
  vi.setSystemTime(Date.UTC(2026, 0, 28, 12));
  await add(3_000, "late");
  vi.setSystemTime(Date.UTC(2026, 0, 31, 12));
  expect((await owner.query(api.weeklySummary.get, { projectId }))?.truncated).toBe(false);
  await owner.mutation(api.budgets.create, { projectId, name: "Month", period: "month", limitUsd: 500, warnAtPercent: 80, emailTo: ["ada@example.com"] });
  expect((await owner.query(api.weeklySummary.get, { projectId }))?.truncated).toBe(true);
  while (!(await t.mutation(internal.alertStats.backfillStep, { projectId })).done);
  const counted = await owner.query(api.weeklySummary.get, { projectId });
  expect(counted?.truncated).toBe(false);
  expect(counted?.preview.lines).toContain('Budget "Month": $6000.00 of $500 this month');
});

test("annotators and viewers cannot change the weekly summary; developers can", async () => {
  const { t, projectId, settings } = await setup();
  for (const orgRole of ["annotator", "org:viewer"]) {
    await expect(t.withIdentity({ subject: orgRole, orgId: "org", orgRole }).mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["a@example.com"] })).rejects.toThrow("Developer access required");
  }
  expect(await settings()).toBeNull();
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: ["a@example.com"] });
  expect((await settings())?.emailTo).toEqual(["a@example.com"]);
});

test("the summary that is sent counts every run of both weeks, past 5,000, and sends once", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-01-26T08:00:00.000Z") });
  const sent: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body).text); return new Response("ok"); });
  try {
    const { t, projectId, owner } = await setup();
    const at = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const add = (count: number, run: { unknownCostSteps?: number; runId: string; days: number; status: "completed" | "failed"; totalCostUsd: number; primaryModel: string }) => t.run(async (ctx) => {
      const { days, runId, ...rest } = run;
      for (let i = 0; i < count; i++) await ctx.db.insert("agentRuns", { ...rest, runId: `${runId}-${i}`, projectId, spanCount: 1, startedAt: at(days), createdAt: at(days) });
    });
    await add(1, { runId: "too-old", unknownCostSteps: 7, days: 14.5, status: "failed", totalCostUsd: 900, primaryModel: "old" });
    await add(1_000, { unknownCostSteps: 1, runId: "last-week", days: 9, status: "completed", totalCostUsd: 0.01, primaryModel: "small" });
    await add(1, { unknownCostSteps: 2, runId: "big", days: 6, status: "failed", totalCostUsd: 30, primaryModel: "large" });
    await add(5_999, { runId: "small", days: 1, status: "completed", totalCostUsd: 0.01, primaryModel: "small" });
    await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: [], slackUrl: "https://hooks.slack.com/services/T/B/x" });
    await owner.mutation(api.budgets.create, { projectId, name: "Month", period: "month", limitUsd: 500, warnAtPercent: 80, emailTo: ["ada@example.com"] });
    for (let i = 0; i < 2; i++) {
      await t.action(internal.weeklySummary.sendAll, {});
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    }
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("Runs: 6,000 (up 500% on last week)");
    expect(sent[0]).toContain("Failed runs: 1,");
    expect(sent[0]).toContain("Spend: $89.99 + unknown. 2 steps have no known cost, so the real total may be higher.");
    expect(sent[0]).toContain("Biggest spend: small $59.99, large $30.00 + unknown");
    expect(sent[0]).toContain('Budget "Month": $999.99 of $500 this month');
    expect(sent[0]).toContain("$30.00 + unknown large, failed, run big-0");
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
