import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const saved = process.env.UNCOIL_RETENTION_SECRET;
beforeEach(() => {
  process.env.UNCOIL_RETENTION_SECRET = "right-secret";
});
afterEach(() => {
  if (saved === undefined) delete process.env.UNCOIL_RETENTION_SECRET;
  else process.env.UNCOIL_RETENTION_SECRET = saved;
});

// The reminder job runs without a signed-in user, so it needs its own guarded way to see a project's first run.
test("the reminder job sees a project's first run only with the job secret", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));

  expect(await t.query(api.agentRuns.jobHasFirstRun, { jobSecret: "right-secret", projectId })).toBe(false);
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "r1", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: new Date().toISOString(), projectId }));
  expect(await t.query(api.agentRuns.jobHasFirstRun, { jobSecret: "right-secret", projectId })).toBe(true);
  await expect(t.query(api.agentRuns.jobHasFirstRun, { jobSecret: "wrong", projectId })).rejects.toThrow("unauthorized");
});
