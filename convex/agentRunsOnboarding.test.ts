/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const serverSecret = "server-secret-for-tests";
process.env.EVALUATION_INTERNAL_SECRET = serverSecret;

test("onboarding state ignores setup-check runs when finding the first agent run", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash", apiKeyStatus: "active" }));
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const insert = (runId: string, createdAt: string) =>
    t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: createdAt, createdAt, projectId }));

  await insert("onboarding-abc", "2026-11-01T00:00:00.000Z");
  await insert("doctor_123", "2026-11-01T00:01:00.000Z");
  expect(await owner.query(api.agentRuns.getProjectOnboardingState, { projectId })).toMatchObject({ hasReceivedFirstSpan: false, firstRunId: null });

  await insert("run_real", "2026-11-01T00:02:00.000Z");
  expect(await owner.query(api.agentRuns.getProjectOnboardingState, { projectId })).toMatchObject({ hasReceivedFirstSpan: true, firstRunId: "run_real" });
});

test("run list hides runs older than the plan window, including right after a downgrade", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash", apiKeyStatus: "active", planTier: "pro" }));
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  for (const [runId, days] of [["free", 29], ["pro", 31], ["older", 89], ["expired", 91]] as const) {
    await t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: daysAgo(days), createdAt: daysAgo(days), projectId }));
  }
  const list = async () => (await owner.query(api.agentRuns.getRunsPageByProject, { projectId, status: "all", paginationOpts: { numItems: 10, cursor: null } })).page.map((run) => run.runId).sort();

  expect(await list()).toEqual(["free", "older", "pro"]);
  await t.run((ctx) => ctx.db.patch(projectId, { planTier: "free" }));
  expect(await list()).toEqual(["free"]);
});

test("a run takes its session id from the first span that carries one", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash", apiKeyStatus: "active" }));
  const span = (createdAt: string, sessionId?: string) =>
    t.mutation(api.agentRuns.upsertRunFromSpan, { serverSecret, runId: "run_sess", projectId, costUsd: 0, spanType: "llm_call", createdAt, sessionId });
  const stored = () => t.run(async (ctx) => (await ctx.db.query("agentRuns").collect())[0].sessionId ?? null);

  await span("2026-11-01T00:00:00.000Z", "");
  expect(await stored()).toBeNull();
  await span("2026-11-01T00:00:01.000Z", "  ");
  expect(await stored()).toBeNull();
  await span("2026-11-01T00:00:02.000Z", " sess_1 ");
  expect(await stored()).toBe("sess_1");
  await span("2026-11-01T00:00:03.000Z", "sess_2");
  expect(await stored()).toBe("sess_1");
});
