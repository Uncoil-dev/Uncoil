import { convexTest } from "convex-test";
import { anyApi } from "convex/server";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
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
  return {
    t,
    projectId,
    member: t.withIdentity({
      subject: "member",
      orgId: "org",
      email: "member@example.com",
    }),
    outsider: t.withIdentity({ subject: "outsider", orgId: "other" }),
  };
}

async function seed(
  t: Awaited<ReturnType<typeof setup>>["t"],
  projectId: Id<"projects">,
  count: number,
) {
  await t.run(async (ctx) => {
    for (let i = 1; i <= count; i++) {
      await ctx.db.insert("auditLogs", {
        projectId,
        actorId: "owner",
        action: "test.seed",
        resource: `item-${i}`,
        summary: `Entry ${i}`,
        createdAt: i,
      });
    }
  });
}

test("listByProject returns entries newest first", async () => {
  const { t, member, projectId } = await setup();
  await seed(t, projectId, 3);
  const rows = await member.query(api.auditLogs.listByProject, { projectId });
  expect(rows.map((r) => r.summary)).toEqual(["Entry 3", "Entry 2", "Entry 1"]);
});

test("limit is clamped between 1 and 250", async () => {
  const { t, member, projectId } = await setup();
  await seed(t, projectId, 260);
  const list = (limit?: number) =>
    member.query(api.auditLogs.listByProject, { projectId, limit });
  expect(await list(0)).toHaveLength(1);
  expect(await list(-5)).toHaveLength(1);
  expect(await list(10)).toHaveLength(10);
  expect(await list(1000)).toHaveLength(250);
  expect(await list()).toHaveLength(100);
  const [newest] = await list(0);
  expect(newest.summary).toBe("Entry 260");
});

test("people outside the project get an empty list", async () => {
  const { t, member, outsider, projectId } = await setup();
  await seed(t, projectId, 1);
  expect(await member.query(api.auditLogs.listByProject, { projectId })).toHaveLength(1);
  expect(await outsider.query(api.auditLogs.listByProject, { projectId })).toEqual([]);
  expect(await t.query(api.auditLogs.listByProject, { projectId })).toEqual([]);
});

test("nobody can write an entry of their own by calling the server directly", async () => {
  const { t, projectId } = await setup();
  for (const orgRole of ["owner", "admin", "member", "annotator", "viewer"]) {
    const person = t.withIdentity({ subject: orgRole, orgId: "org", orgRole });
    await expect(
      person.mutation(anyApi.auditLogs.record, { projectId, action: "rotated", resource: "api_key", summary: "Project API key rotated" }),
    ).rejects.toThrow();
  }
  expect(await t.run((ctx) => ctx.db.query("auditLogs").collect())).toEqual([]);
});

/** What each change to alerts, budgets, the cost cap and the stop switch writes, made by a signed-in member on a paid project. */
async function changes() {
  const { t, member, projectId, outsider } = await setup();
  await t.run((ctx) => ctx.db.patch(projectId, { planTier: "pro", apiKeyHash: "key", apiKeyStatus: "active" }));
  const entries = async () => (await member.query(api.auditLogs.listByProject, { projectId })).reverse();
  /** The summaries, after checking that the same person is on every entry. */
  const by = async (actorId: string, actorEmail?: string) => {
    const rows = await entries();
    for (const row of rows) expect(row).toMatchObject({ projectId, actorId, createdAt: expect.any(Number) });
    for (const row of rows) expect(row.actorEmail).toBe(actorEmail);
    return rows.map((row) => `${row.action}: ${row.summary}`);
  };
  return { t, member, outsider, projectId, entries, by };
}
const PRIVATE = { name: "Private rule name", environment: "private-env", emailTo: ["private@example.com"], slackUrl: "https://hooks.slack.com/services/T0/B0/private", webhookUrl: "https://private.example.com/hook" };

test("alert rules: adding, pausing, turning on, snoozing, waking and deleting are recorded", async () => {
  const { member, projectId, by } = await changes();
  const ruleId = await member.mutation(api.alertRules.create, { projectId, metric: "failed_runs", threshold: 2, windowMinutes: 60, webhookSecret: "private-signing-secret", ...PRIVATE });
  await member.mutation(api.alertRules.setEnabled, { ruleId, enabled: false });
  await member.mutation(api.alertRules.setEnabled, { ruleId, enabled: false });
  await member.mutation(api.alertRules.setEnabled, { ruleId, enabled: true });
  const until = await member.mutation(api.alertRules.snooze, { ruleId, minutes: 30 });
  await member.mutation(api.alertRules.snooze, { ruleId, minutes: null });
  await member.mutation(api.alertRules.snooze, { ruleId, minutes: null });
  await member.mutation(api.alertRules.remove, { ruleId });
  const rule = "alert rule: failed runs over 2, window 60 min";
  expect(await by("member", "member@example.com")).toEqual([
    `alert_rule.created: Added ${rule}. Sent by email, Slack, webhook`,
    `alert_rule.paused: Paused ${rule}`,
    `alert_rule.resumed: Turned on ${rule}`,
    `alert_rule.snoozed: Snoozed ${rule}. Until ${new Date(until!).toISOString()}`,
    `alert_rule.woken: Ended the snooze of ${rule}`,
    `alert_rule.deleted: Deleted ${rule}`,
  ]);
});

test("alert rules: choosing whether messages carry error text is recorded", async () => {
  const { member, projectId, by } = await changes();
  const ruleId = await member.mutation(api.alertRules.create, { projectId, metric: "cost_usd", threshold: 5, windowMinutes: 1440, ...PRIVATE });
  await member.mutation(api.alertRules.setIncludeError, { ruleId, includeError: false });
  await member.mutation(api.alertRules.setIncludeError, { ruleId, includeError: true });
  await member.mutation(api.alertRules.setIncludeError, { ruleId, includeError: false });
  const rule = "alert rule: cost in dollars over 5, window 1440 min";
  expect((await by("member", "member@example.com")).slice(1)).toEqual([
    `alert_rule.updated: Added error text to the messages of ${rule}`,
    `alert_rule.updated: Took error text out of the messages of ${rule}`,
  ]);
});

test("quiet hours: turning them on and off is recorded", async () => {
  const { member, projectId, by } = await changes();
  const save = (enabled: boolean) => member.mutation(api.alertRules.setQuietHours, { projectId, enabled, startMinute: 1350, endMinute: 420, timezone: "Europe/Oslo" });
  await save(false);
  await save(true);
  await save(true);
  await save(false);
  await save(false);
  expect(await by("member", "member@example.com")).toEqual(["quiet_hours.on: Alert quiet hours set to 22:30-07:00 Europe/Oslo", "quiet_hours.off: Alert quiet hours turned off"]);
});

test("cost budgets: adding, pausing, turning on and deleting are recorded", async () => {
  const { member, projectId, by } = await changes();
  const budgetId = await member.mutation(api.budgets.create, { projectId, period: "month", limitUsd: 100, warnAtPercent: 80, ...PRIVATE });
  await member.mutation(api.budgets.setEnabled, { budgetId, enabled: false });
  await member.mutation(api.budgets.setEnabled, { budgetId, enabled: true });
  await member.mutation(api.budgets.setEnabled, { budgetId, enabled: true });
  await member.mutation(api.budgets.remove, { budgetId });
  expect(await by("member", "member@example.com")).toEqual([
    "cost_budget.created: Added cost budget: $100 a month",
    "cost_budget.paused: Paused cost budget: $100 a month",
    "cost_budget.resumed: Turned on cost budget: $100 a month",
    "cost_budget.deleted: Deleted cost budget: $100 a month",
  ]);
});

test("cost cap: setting, changing and removing it is recorded with the old value", async () => {
  const { member, projectId, by } = await changes();
  for (const maxCostUsd of [2.5, 2.5, 4, null, null]) await member.mutation(api.guardHalts.setProjectCap, { projectId, maxCostUsd });
  expect(await by("member", "member@example.com")).toEqual([
    "cost_cap.set: Cost cap per run set to $2.5 (was not set)",
    "cost_cap.set: Cost cap per run set to $4 (was $2.5)",
    "cost_cap.removed: Cost cap per run removed (was $4)",
  ]);
});

test("stop switch: turning it on and off is recorded once each", async () => {
  const { member, projectId, by } = await changes();
  await member.mutation(api.guardHalts.stopProject, { projectId, reason: "private reason" });
  await member.mutation(api.guardHalts.stopProject, { projectId, reason: "private reason" });
  await member.mutation(api.guardHalts.clearHalt, { projectId, scope: "project" });
  await member.mutation(api.guardHalts.clearHalt, { projectId, scope: "project" });
  expect(await by("member", "member@example.com")).toEqual(["stop_switch.on: Stop switch turned on for every run", "stop_switch.off: Stop switch turned off for every run"]);
});

test("changes made with the API key say so, without the key, run, agent or reason", async () => {
  const { t, by, entries } = await changes();
  await t.mutation(api.guardHalts.setCap, { apiKeyHash: "key", maxCostUsd: 3 });
  await t.mutation(api.guardHalts.set, { apiKeyHash: "key", scope: "agent", target: "private-agent", reason: "private reason" });
  await t.mutation(api.guardHalts.set, { apiKeyHash: "key", scope: "run", target: "private-run" });
  await t.mutation(api.guardHalts.clear, { apiKeyHash: "key", scope: "agent", target: "private-agent" });
  await t.mutation(api.guardHalts.setCap, { apiKeyHash: "key", maxCostUsd: null });
  expect(await by("api_key")).toEqual([
    "cost_cap.set: Cost cap per run set to $3 (was not set)",
    "stop_switch.on: Stop switch turned on for one agent",
    "stop_switch.on: Stop switch turned on for one run",
    "stop_switch.off: Stop switch turned off for one agent",
    "cost_cap.removed: Cost cap per run removed (was $3)",
  ]);
  expect(JSON.stringify(await entries())).not.toMatch(/private|"key"/);
});

test("names, addresses, secrets and reasons people typed never reach the log", async () => {
  const { member, projectId, entries } = await changes();
  await member.mutation(api.alertRules.create, { projectId, metric: "failed_runs", threshold: 2, windowMinutes: 60, webhookSecret: "private-signing-secret", ...PRIVATE });
  await member.mutation(api.budgets.create, { projectId, period: "week", limitUsd: 10, warnAtPercent: 80, ...PRIVATE });
  await member.mutation(api.guardHalts.stopProject, { projectId, reason: "private reason" });
  const rows = await entries();
  expect(rows).toHaveLength(3);
  expect(JSON.stringify(rows)).not.toMatch(/private/i);
});

test("a change that is refused leaves no entry", async () => {
  const { t, outsider, projectId } = await changes();
  const viewer = t.withIdentity({ subject: "viewer", orgId: "org", org_role: "viewer" });
  for (const person of [outsider, viewer]) {
    await expect(person.mutation(api.guardHalts.stopProject, { projectId })).rejects.toThrow();
    await expect(person.mutation(api.guardHalts.setProjectCap, { projectId, maxCostUsd: 1 })).rejects.toThrow();
    await expect(person.mutation(api.alertRules.create, { projectId, metric: "failed_runs", threshold: 2, windowMinutes: 60, ...PRIVATE })).rejects.toThrow();
  }
  await t.run((ctx) => ctx.db.patch(projectId, { planTier: "free" }));
  expect(await t.mutation(api.guardHalts.set, { apiKeyHash: "key", scope: "project" })).toEqual({ upgradeRequired: true });
  expect(await t.run((ctx) => ctx.db.query("auditLogs").collect())).toEqual([]);
});
