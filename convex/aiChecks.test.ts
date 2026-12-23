import { HOSTED_AI } from "../src/lib/hosted-ai";
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api, internal as internalApi } from "./_generated/api";
import schema from "./schema";
import { INCLUDED_AI_CHECKS_PER_MONTH, monthKey } from "../src/lib/plan-limits";

const modules = import.meta.glob("./**/*.ts");

test("the Billing summary shows what is left this month, live top-ups and usage by day and check type", async () => {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const projectId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Pro", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const, aiCheckLevel: 5_000 });
    await ctx.db.insert("aiCheckTopups", { projectId, checks: 10_000, remaining: 9_000, createdAt: now, expiresAt: now + 86_400_000 });
    await ctx.db.insert("aiCheckTopups", { projectId, checks: 10_000, remaining: 10_000, createdAt: now - 400 * 86_400_000, expiresAt: now - 1 });
    return projectId;
  });
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  await owner.mutation(api.evaluators.useAiCheck, { projectId });
  await owner.mutation(api.evaluators.useAiCheck, { projectId });
  const summary = await owner.query(api.aiChecks.summary, { projectId });
  expect(summary).toMatchObject({ planTier: "pro", level: 5_000, monthlyLimit: INCLUDED_AI_CHECKS_PER_MONTH.pro + 5_000, usedThisMonth: 2, topupChecksLeft: 9_000 });
  expect(summary.topups).toHaveLength(2);
  expect(summary.days.at(-1)).toMatchObject({ judge: 0, tests: 2 });
  await expect(t.withIdentity({ subject: "stranger", orgId: "other" }).query(api.aiChecks.summary, { projectId })).rejects.toThrow();
});

test("a paid project's owner is emailed once at 80% of the month's AI checks and once when they run out, unless alerts are off", async () => {
  const t = convexTest(schema, modules);
  const limit = INCLUDED_AI_CHECKS_PER_MONTH.pro;
  const projectId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Pro", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const });
    await ctx.db.insert("aiCheckMonthlyUsage", { projectId, month: monthKey(new Date()), used: Math.ceil(limit * 0.8) - 2 });
    return projectId;
  });
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const notices = () => t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).map((job) => (job.args[0] as { kind: string }).kind));
  await owner.mutation(api.evaluators.useAiCheck, { projectId });
  expect(await notices()).toEqual([]);
  await owner.mutation(api.evaluators.useAiCheck, { projectId });
  await owner.mutation(api.evaluators.useAiCheck, { projectId });
  expect(await notices()).toEqual(["warn"]);
  await t.run(async (ctx) => {
    const row = (await ctx.db.query("aiCheckMonthlyUsage").collect())[0];
    await ctx.db.patch(row._id, { used: limit });
  });
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId })).toBe(false);
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId })).toBe(false);
  expect(await notices()).toEqual(["warn", "empty"]);
  expect((await owner.query(api.aiChecks.summary, { projectId })).alerts).toBe(true);
  await owner.mutation(api.aiChecks.setAlerts, { projectId, alerts: false });
  expect((await owner.query(api.aiChecks.summary, { projectId })).alerts).toBe(false);
});

test("an internal test project never gets AI checks on Uncoil's key, even on the Enterprise plan", async () => {
  const t = convexTest(schema, modules);
  const [normal, internal] = await t.run(async (ctx) => [
    await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Enterprise", clerkOrgId: "org", clerkUserId: "owner", planTier: "enterprise" as const }),
    await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "enterprise" as const, isInternalTest: true }),
  ]);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: normal })).toBe(true);
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: internal })).toBe(false);
});

test("an internal test project gets no AI-check emails and no top-up checks", async () => {
  const t = convexTest(schema, modules);
  const { internal, normal } = await t.run(async (ctx) => {
    const internal = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Test", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const, isInternalTest: true });
    const normal = await ctx.db.insert("projects", { hostedAi: { provider: HOSTED_AI.id, by: "owner", at: 0 }, name: "Real", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const });
    await ctx.db.insert("aiCheckTopups", { projectId: internal, checks: 100, remaining: 100, createdAt: Date.now(), expiresAt: Date.now() + 86_400_000 });
    return { internal, normal };
  });
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  expect(await owner.mutation(api.evaluators.useAiCheck, { projectId: internal })).toBe(false);
  expect(await t.query(internalApi.aiChecks.noticeTarget, { projectId: internal })).toBeNull();
  expect(await t.query(internalApi.aiChecks.noticeTarget, { projectId: normal })).toMatchObject({ name: "Real" });
});
