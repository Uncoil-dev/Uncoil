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

// Convex typechecks with convex/tsconfig.json, which has no "@/" path alias,
// so app code pulled into convex/ must reach its own imports by relative path.
test("app modules imported from convex/ avoid the @/ alias", async () => {
  const { readFileSync } = await import("node:fs");
  const { dirname, resolve } = await import("node:path");
  const root = resolve(__dirname, "..");
  const seen = new Set<string>();
  const offenders: string[] = [];
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const [, spec] of source.matchAll(/from\s+["']([^"']+)["']/g)) {
      if (spec.startsWith("@/")) offenders.push(`${file.slice(root.length + 1)} -> ${spec}`);
      else if (spec.startsWith(".")) visit(`${resolve(dirname(file), spec)}.ts`);
    }
  };
  visit(resolve(__dirname, "../src/lib/onboarding-navigation.ts"));
  expect(offenders).toEqual([]);
});
