import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { INCLUDED_AI_CHECKS_PER_MONTH } from "../src/lib/plan-limits";

const modules = import.meta.glob("./**/*.ts");

test("the Billing summary shows what is left this month, live top-ups and usage by day and check type", async () => {
  const t = convexTest(schema, modules);
  const now = Date.now();
  const projectId = await t.run(async (ctx) => {
    const projectId = await ctx.db.insert("projects", { name: "Pro", clerkOrgId: "org", clerkUserId: "owner", planTier: "pro" as const, aiCheckLevel: 5_000 });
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
