/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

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
