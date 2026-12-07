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

test("a span that arrives after a later one does not move the run's timestamps back", async () => {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
  );
  const span = (createdAt: string, costUsd: number) => ({
    runId: "r1", projectId, costUsd, spanType: "llm", createdAt,
  });

  await t.mutation(api.agentRuns.upsertRunFromSpan, span("2026-01-01T00:00:10.000Z", 0.2));
  await t.mutation(api.agentRuns.upsertRunFromSpan, span("2026-01-01T00:00:05.000Z", 0.3));

  const run = await t.run((ctx) => ctx.db.query("agentRuns").first());
  expect(run).toMatchObject({
    spanCount: 2,
    startedAt: "2026-01-01T00:00:05.000Z",
    lastSpanAt: "2026-01-01T00:00:10.000Z",
    updatedAt: "2026-01-01T00:00:10.000Z",
  });
  expect(run?.totalCostUsd).toBeCloseTo(0.5);
});

test("the runs list narrows by environment and session through indexes without mixing in other runs", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner", orgId: "org" });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  const otherId = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org", clerkUserId: "owner" }));
  const at = new Date().toISOString();
  const add = (pid: typeof projectId, runId: string, extra: { environment?: string; sessionId?: string }) =>
    t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: at, createdAt: at, projectId: pid, ...extra }));
  await add(projectId, "prod-a", { environment: "prod", sessionId: "s1" });
  await add(projectId, "prod-b", { environment: "prod" });
  await add(projectId, "dev-a", { environment: "dev", sessionId: "s1" });
  await add(otherId, "other-prod", { environment: "prod", sessionId: "s1" });
  const list = async (filters: { environment?: string; sessionId?: string }) =>
    (await owner.query(api.agentRuns.getRunsPageByProject, { projectId, status: "all", ...filters, paginationOpts: { numItems: 10, cursor: null } })).page.map((r) => r.runId).sort();

  expect(await list({ environment: "prod" })).toEqual(["prod-a", "prod-b"]);
  expect(await list({ sessionId: "s1" })).toEqual(["dev-a", "prod-a"]);
  expect(await list({ sessionId: "s1", environment: "prod" })).toEqual(["prod-a"]);
});
