/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { KEEP_DAYS } from "../src/lib/retention";
const modules = import.meta.glob("./**/*.ts");

async function setup(planTier?: string) {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Mine", clerkOrgId: "org", clerkUserId: "owner", ...(planTier ? { planTier: planTier as "enterprise" } : {}) }));
  const addRun = (runId: string, keepUntil?: number) => t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", {
      runId, status: "failed", spanCount: 1, totalCostUsd: 0, projectId, startedAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z", ...(keepUntil ? { keepUntil } : {}),
    });
    if (keepUntil) await ctx.db.insert("keptRuns", { projectId, runId, keepUntil });
  });
  return { t, projectId, addRun, owner: t.withIdentity({ subject: "owner" }) };
}

test("keeping a run holds it for the keep window, shows it in the runs list past the plan window, and can be undone", async () => {
  const { t, projectId, addRun, owner } = await setup();
  await addRun("r1");
  const before = Date.now();
  const kept = await owner.mutation(api.keptRuns.keepRun, { projectId, runId: "r1", keep: true });
  expect(kept.keepUntil).toBeGreaterThanOrEqual(before + KEEP_DAYS * 86_400_000);
  const page = await owner.query(api.agentRuns.getRunsPageByProject, { projectId, status: "all", paginationOpts: { numItems: 10, cursor: null } });
  expect(page.page.map((run) => run.runId)).toEqual(["r1"]);
  expect(await owner.query(api.keptRuns.keptRunUsage, { projectId })).toEqual({ kept: 1, limit: 200, keepDays: KEEP_DAYS });

  await owner.mutation(api.keptRuns.keepRun, { projectId, runId: "r1", keep: false });
  expect(await owner.query(api.keptRuns.keptRunUsage, { projectId })).toMatchObject({ kept: 0 });
  const after = await owner.query(api.agentRuns.getRunsPageByProject, { projectId, status: "all", paginationOpts: { numItems: 10, cursor: null } });
  expect(after.page).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query("agentRuns").collect())).toHaveLength(1);
  expect(await t.run((ctx) => ctx.db.query("keptRuns").collect())).toEqual([]);
});

test("a full plan refuses a new keep but still refreshes a run that is already kept", async () => {
  const { projectId, addRun, owner } = await setup();
  const later = Date.now() + 60_000;
  for (let i = 0; i < 200; i++) await addRun(`k${i}`, later);
  await addRun("new");
  await expect(owner.mutation(api.keptRuns.keepRun, { projectId, runId: "new", keep: true })).rejects.toMatchObject({ data: { code: "kept_run_limit", message: expect.stringContaining("keeps up to 200 runs") } });
  const refreshed = await owner.mutation(api.keptRuns.keepRun, { projectId, runId: "k0", keep: true });
  expect(refreshed.keepUntil).toBeGreaterThan(later);
});

test("enterprise gets the largest cap, and strangers can neither keep nor read the count", async () => {
  const { projectId, addRun, owner, t } = await setup("enterprise");
  await addRun("r1");
  expect(await owner.query(api.keptRuns.keptRunUsage, { projectId })).toMatchObject({ limit: 10_000 });
  const stranger = t.withIdentity({ subject: "someone", org_id: "elsewhere" });
  await expect(stranger.mutation(api.keptRuns.keepRun, { projectId, runId: "r1", keep: true })).rejects.toThrow("access denied");
  expect(await stranger.query(api.keptRuns.keptRunUsage, { projectId })).toBeNull();
  await expect(owner.mutation(api.keptRuns.keepRun, { projectId, runId: "missing", keep: true })).rejects.toThrow("Run not found");
});

test("annotators and viewers cannot keep runs; developers can", async () => {
  const { t, projectId, addRun } = await setup();
  await addRun("r1");
  for (const orgRole of ["annotator", "org:viewer"]) {
    await expect(t.withIdentity({ subject: orgRole, orgId: "org", orgRole }).mutation(api.keptRuns.keepRun, { projectId, runId: "r1", keep: true })).rejects.toThrow("Developer access required");
  }
  expect(await t.run((ctx) => ctx.db.query("keptRuns").collect())).toHaveLength(0);
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.keptRuns.keepRun, { projectId, runId: "r1", keep: true });
  expect(await t.run((ctx) => ctx.db.query("keptRuns").collect())).toHaveLength(1);
});
