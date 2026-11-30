import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { continueSetupHref } from "../src/lib/onboarding-navigation";
const modules = import.meta.glob("./**/*.ts");

test("onboarding state exposes recent run ids so setup-check runs do not end setup", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", onboardingStep: "install" }));
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const addRun = (runId: string, createdAt: number) =>
    t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: new Date(createdAt).toISOString(), createdAt: new Date(createdAt).toISOString(), projectId }));

  await addRun("onboarding-abc", 1);
  const checkOnly = await owner.query(api.agentRuns.getProjectOnboardingState, { projectId });
  expect(checkOnly?.recentRunIds).toEqual(["onboarding-abc"]);
  expect(continueSetupHref(projectId, checkOnly?.onboardingStep, checkOnly?.recentRunIds)).toBe("/onboarding/install");

  await addRun("run_1", 2);
  const withReal = await owner.query(api.agentRuns.getProjectOnboardingState, { projectId });
  expect(withReal?.recentRunIds).toEqual(["run_1", "onboarding-abc"]);
  expect(continueSetupHref(projectId, withReal?.onboardingStep, withReal?.recentRunIds)).toBe(`/dashboard/${projectId}`);
});
