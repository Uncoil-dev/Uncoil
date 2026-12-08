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

test("the overview run trend counts every run in the range by day, for this project only", async () => {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ subject: "owner" });
  const [projectId, otherId] = await t.run(async (ctx) => [
    await ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org-a", clerkUserId: "owner" }),
    await ctx.db.insert("projects", { name: "Other", clerkOrgId: "org-b", clerkUserId: "someone" }),
  ]);
  const daysAgo = (days: number, extraMs = 0) => new Date(Date.now() - days * 86_400_000 + extraMs).toISOString();
  await t.run(async (ctx) => {
    const add = (projectId: typeof otherId, runId: string, startedAt: string, status: "completed" | "failed", finishedAt?: string) =>
      ctx.db.insert("agentRuns", { runId, status, spanCount: 1, totalCostUsd: 0, startedAt, finishedAt, createdAt: startedAt, projectId });
    for (let i = 0; i < 30; i++) await add(projectId, `today-${i}`, daysAgo(0, -i * 1000), "completed", daysAgo(0, -i * 1000 + 2000));
    await add(projectId, "yesterday", daysAgo(1), "failed", daysAgo(1, 4000));
    await add(projectId, "two-days", daysAgo(2), "completed");
    await add(projectId, "too-old", daysAgo(10), "failed");
    await add(otherId, "other-project", daysAgo(0), "failed");
  });

  const trend = await owner.query(api.agentRuns.getRunTrendByProject, { projectId, days: 3 });
  expect(trend?.days.map(({ runs, failed }) => ({ runs, failed }))).toEqual([
    { runs: 1, failed: 0 },
    { runs: 1, failed: 1 },
    { runs: 30, failed: 0 },
  ]);
  expect(trend?.capped).toBe(false);
  expect(trend?.p95DurationMs).toBe(2000);

  const capped = await owner.query(api.agentRuns.getRunTrendByProject, { projectId, days: 3, limit: 10 });
  expect(capped?.capped).toBe(true);
  expect(await t.withIdentity({ subject: "stranger" }).query(api.agentRuns.getRunTrendByProject, { projectId, days: 3 })).toBeNull();
});
