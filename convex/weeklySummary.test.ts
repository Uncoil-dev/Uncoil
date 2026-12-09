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

test("without its own Slack link the summary uses the project's alert channel", async () => {
  const { t, owner, projectId, settings } = await setup();
  await expect(owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: [] })).rejects.toThrow("Add an email address");
  const alertUrl = "https://hooks.slack.com/services/T000/B000/alertchannel";
  await t.run((ctx) => ctx.db.patch(projectId, { slackWebhookUrl: alertUrl }));
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: [] });
  const summaryId = (await settings())!._id;
  expect((await t.query(internal.weeklySummary.content, { summaryId }))?.settings.slackUrl).toBe(alertUrl);
  expect(await owner.query(api.weeklySummary.get, { projectId })).toMatchObject({ usesAlertSlack: true, hasSlack: false });

  const own = "https://hooks.slack.com/services/T000/B000/ownlink";
  await owner.mutation(api.weeklySummary.save, { projectId, enabled: true, emailTo: [], slackUrl: own });
  expect((await t.query(internal.weeklySummary.content, { summaryId }))?.settings.slackUrl).toBe(own);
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
