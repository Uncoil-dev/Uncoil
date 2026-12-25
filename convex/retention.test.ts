import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isJobAuthorized } from "./retention";
import { LINKED_TABLES, SWEPT_TABLES } from "./linkedRecords";
import schema from "./schema";
import { periodBounds } from "./spendMetrics";

const modules = import.meta.glob("./**/*.ts");
const SECRET = "retention-test-secret";
const CUTOFF = Date.parse("2026-01-10T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const saved = {
  uncoil: process.env.UNCOIL_RETENTION_SECRET,
  legacy: process.env.TRACIFY_RETENTION_SECRET,
};
beforeEach(() => {
  process.env.UNCOIL_RETENTION_SECRET = SECRET;
  delete process.env.TRACIFY_RETENTION_SECRET;
});
afterEach(() => {
  for (const [key, value] of [
    ["UNCOIL_RETENTION_SECRET", saved.uncoil],
    ["TRACIFY_RETENTION_SECRET", saved.legacy],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) =>
    ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }),
  );
  return { t, projectId };
}

type T = Awaited<ReturnType<typeof setup>>["t"];

function addRun(t: T, projectId: Id<"projects">, runId: string, fields: { createdAt?: string; startedAt: string }) {
  return t.run((ctx) =>
    ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, projectId, ...fields }),
  );
}

function addSession(t: T, projectId: Id<"projects">, sessionId: string, lastSeenAt: string) {
  return t.run((ctx) =>
    ctx.db.insert("sessions", {
      projectId,
      sessionId,
      tags: [],
      firstSeenAt: lastSeenAt,
      lastSeenAt,
      traceCount: 1,
      spanCount: 1,
      totalCostUsd: 0,
      latestStatus: "completed",
    }),
  );
}

function addCache(t: T, projectId: Id<"projects">, runId: string, updatedAt: number) {
  return t.run((ctx) => ctx.db.insert("runSpanCache", { projectId, runId, spans: [], updatedAt, source: "test" }));
}

/** Reads every page of the saved copies the way the daily job does. */
async function sweep(t: T, projectId: Id<"projects">, table: (typeof SWEPT_TABLES)[number], olderThan = CUTOFF) {
  let found = 0;
  let cursor: string | null = null;
  do {
    const page: { found: number; continueCursor: string | null } = await t.mutation(api.retention.sweepLinkedRecords, { projectId, olderThan, jobSecret: SECRET, table, cursor });
    found += page.found;
    cursor = page.continueCursor;
  } while (cursor);
  return found;
}

const count = (t: T, table: "agentRuns" | "sessions" | "runSpanCache") =>
  t.run(async (ctx) => (await ctx.db.query(table).collect()).length);

test("deletes only records strictly older than the cutoff, in all three tables", async () => {
  const { t, projectId } = await setup();
  await addRun(t, projectId, "old", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });
  await addRun(t, projectId, "exact", { createdAt: iso(CUTOFF), startedAt: iso(CUTOFF) });
  await addRun(t, projectId, "new", { createdAt: iso(CUTOFF + 1), startedAt: iso(CUTOFF + 1) });
  await addSession(t, projectId, "s-old", iso(CUTOFF - 1));
  await addSession(t, projectId, "s-exact", iso(CUTOFF));
  await addCache(t, projectId, "old", CUTOFF - 1);
  await addCache(t, projectId, "exact", CUTOFF);

  const result = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });

  expect(result).toEqual({ deleted: 3, hasMore: false, linked: {}, linkedDeleted: false });
  const runs = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(runs.map((r) => r.runId).sort()).toEqual(["exact", "new"]);
  expect(await count(t, "sessions")).toBe(1);
  expect(await count(t, "runSpanCache")).toBe(1);
});

test("a run without createdAt is judged by startedAt, and unparsable timestamps are kept", async () => {
  const { t, projectId } = await setup();
  await addRun(t, projectId, "legacy-old", { startedAt: iso(CUTOFF - 1000) });
  await addRun(t, projectId, "legacy-new", { startedAt: iso(CUTOFF + 1000) });
  await addRun(t, projectId, "garbage", { createdAt: "not a date", startedAt: "also not a date" });
  await addSession(t, projectId, "s-garbage", "not a date");

  const result = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });

  expect(result.deleted).toBe(1);
  const runs = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(runs.map((r) => r.runId).sort()).toEqual(["garbage", "legacy-new"]);
  expect(await count(t, "sessions")).toBe(1);
});

test("only touches the requested project", async () => {
  const { t, projectId } = await setup();
  const otherId = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "x" }));
  await addRun(t, projectId, "mine", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });
  await addRun(t, otherId, "theirs", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });

  await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });

  const runs = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(runs.map((r) => r.runId)).toEqual(["theirs"]);
});

test("an empty project deletes nothing and reports no more work", async () => {
  const { t, projectId } = await setup();
  expect(await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET })).toEqual({
    deleted: 0,
    hasMore: false,
    linked: {},
    linkedDeleted: false,
  });
});

test("more old runs than one call takes reports hasMore, and repeated calls drain the table and stop", async () => {
  const { t, projectId } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 520; i++) {
      await ctx.db.insert("agentRuns", { runId: `r${i}`, status: "completed", spanCount: 1, totalCostUsd: 0, projectId, createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });
      await ctx.db.insert("runSpanCache", { projectId, runId: `r${i}`, spans: [], updatedAt: CUTOFF - 1, source: "test" });
    }
  });
  const purge = () => t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(await purge()).toMatchObject({ deleted: 1000, hasMore: true });
  expect(await purge()).toMatchObject({ deleted: 40, hasMore: false });
  expect(await count(t, "agentRuns")).toBe(0);
  expect(await count(t, "runSpanCache")).toBe(0);
});

test("large saved copies go a few at a time and do not hold up the runs", async () => {
  const { t, projectId } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 12; i++) await ctx.db.insert("runSpanCache", { projectId, runId: `r${i}`, spans: [], updatedAt: CUTOFF - 1, source: "x".repeat(900_000) });
    for (let i = 0; i < 300; i++) await ctx.db.insert("agentRuns", { runId: `r${i}`, status: "completed", spanCount: 1, totalCostUsd: 0, projectId, createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });
  });
  const purge = () => t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(await purge()).toMatchObject({ deleted: 305, hasMore: true });
  expect(await purge()).toMatchObject({ deleted: 5, hasMore: true });
  expect(await purge()).toMatchObject({ deleted: 2, hasMore: false });
});

test("old records behind a full page of newer ones are still purged, in all three tables", async () => {
  const { t, projectId } = await setup();
  // Newer records are inserted first, so they come first in insertion order; the old ones sit behind them.
  await t.run(async (ctx) => {
    for (let i = 0; i < 500; i++) {
      await ctx.db.insert("runSpanCache", { projectId, runId: `n${i}`, spans: [], updatedAt: CUTOFF + 1, source: "test" });
      await ctx.db.insert("sessions", {
        projectId, sessionId: `n${i}`, tags: [], firstSeenAt: iso(CUTOFF + 1), lastSeenAt: iso(CUTOFF + 1),
        traceCount: 1, spanCount: 1, totalCostUsd: 0, latestStatus: "completed",
      });
      await ctx.db.insert("agentRuns", {
        runId: `n${i}`, status: "completed", spanCount: 1, totalCostUsd: 0, projectId,
        createdAt: iso(CUTOFF + 1), startedAt: iso(CUTOFF + 1),
      });
    }
  });
  await addCache(t, projectId, "old", CUTOFF - 1);
  await addSession(t, projectId, "s-old", iso(CUTOFF - 1));
  await addRun(t, projectId, "old", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });

  const result = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });

  expect(result).toEqual({ deleted: 3, hasMore: false, linked: {}, linkedDeleted: false });
  expect(await count(t, "runSpanCache")).toBe(500);
  expect(await count(t, "sessions")).toBe(500);
  expect(await count(t, "agentRuns")).toBe(500);
});

test("purge rejects callers without a login or the job secret, and unknown projects", async () => {
  const { t, projectId } = await setup();
  await addRun(t, projectId, "old", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });

  await expect(t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF })).rejects.toThrow("Authentication required");
  await expect(
    t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: "wrong" }),
  ).rejects.toThrow("Authentication required");
  await expect(
    t.withIdentity({ subject: "stranger", orgId: "other" }).mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF }),
  ).rejects.toThrow("Project administrator access required");
  expect(await count(t, "agentRuns")).toBe(1);

  await t.run((ctx) => ctx.db.delete(projectId));
  await expect(t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET })).rejects.toThrow(
    "Project not found",
  );
});

test("the project owner and org admins may purge, plain org members may not", async () => {
  const { t, projectId } = await setup();
  await addRun(t, projectId, "old", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });

  const owner = await t
    .withIdentity({ subject: "owner" })
    .mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF });
  expect(owner.deleted).toBe(1);

  await addRun(t, projectId, "old2", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });
  await expect(
    t.withIdentity({ subject: "someone", org_id: "org" }).mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF }),
  ).rejects.toThrow("Project administrator access required");
  expect(await count(t, "agentRuns")).toBe(1);

  const admin = await t
    .withIdentity({ subject: "boss", org_id: "org", org_role: "org:admin" })
    .mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF });
  expect(admin.deleted).toBe(1);
});

test("job secret check: exact match only, and nothing is authorized when no secret is configured", () => {
  expect(isJobAuthorized(SECRET)).toBe(true);
  expect(isJobAuthorized(SECRET + "x")).toBe(false);
  expect(isJobAuthorized(SECRET.slice(0, -1))).toBe(false);
  expect(isJobAuthorized("")).toBe(false);
  expect(isJobAuthorized(undefined)).toBe(false);
  delete process.env.UNCOIL_RETENTION_SECRET;
  expect(isJobAuthorized(SECRET)).toBe(false);
});

test("listProjectsForRetention requires the secret and pages through all projects until done", async () => {
  const { t } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 204; i++) await ctx.db.insert("projects", { name: `P${i}`, planTier: "pro", retentionDays: 14 });
  });

  await expect(t.query(api.retention.listProjectsForRetention, { jobSecret: "wrong" })).rejects.toThrow("Retention job unauthorized");

  const seen: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: { projects: { projectId: string; planTier: string; retentionDays?: number }[]; continueCursor: string | null } =
      await t.query(api.retention.listProjectsForRetention, { jobSecret: SECRET, cursor });
    seen.push(...page.projects.map((p) => p.projectId));
    cursor = page.continueCursor;
    pages++;
  } while (cursor !== null && pages < 10);

  expect(cursor).toBeNull();
  expect(pages).toBe(2);
  expect(new Set(seen).size).toBe(205);
});

test("projects without a plan tier are listed as free", async () => {
  const { t } = await setup();
  const page = await t.query(api.retention.listProjectsForRetention, { jobSecret: SECRET });
  expect(page.projects).toEqual([{ projectId: expect.any(String), planTier: "free", retentionDays: undefined, hasKeptRuns: false }]);
  expect(page.continueCursor).toBeNull();
});

test("kept runs survive the purge without being read, and a lapsed keep lets its run go", async () => {
  const { t, projectId } = await setup();
  const now = Date.now();
  await t.run(async (ctx) => {
    for (let i = 0; i < 500; i++) {
      await ctx.db.insert("agentRuns", {
        runId: `kept${i}`, status: "failed", spanCount: 1, totalCostUsd: 0, projectId,
        createdAt: iso(CUTOFF - 10_000), startedAt: iso(CUTOFF - 10_000), keepUntil: now + 60_000,
      });
      await ctx.db.insert("keptRuns", { projectId, runId: `kept${i}`, keepUntil: now + 60_000 });
    }
    await ctx.db.insert("agentRuns", {
      runId: "lapsed", status: "failed", spanCount: 1, totalCostUsd: 0, projectId,
      createdAt: iso(CUTOFF - 5_000), startedAt: iso(CUTOFF - 5_000), keepUntil: now - 1,
    });
    await ctx.db.insert("keptRuns", { projectId, runId: "lapsed", keepUntil: now - 1 });
  });
  await addRun(t, projectId, "old", { createdAt: iso(CUTOFF - 1), startedAt: iso(CUTOFF - 1) });

  const result = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });

  expect(result).toEqual({ deleted: 2, hasMore: false, linked: {}, linkedDeleted: false });
  const runs = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(runs).toHaveLength(500);
  expect(runs.every((run) => run.runId.startsWith("kept"))).toBe(true);
  expect(await t.run(async (ctx) => (await ctx.db.query("keptRuns").collect()).length)).toBe(500);
});

test("the job learns which projects keep runs and gets exactly their kept run ids", async () => {
  const { t, projectId } = await setup();
  const now = Date.now();
  await t.run(async (ctx) => {
    await ctx.db.insert("keptRuns", { projectId, runId: "kept", keepUntil: now + 60_000 });
    await ctx.db.insert("keptRuns", { projectId, runId: "lapsed", keepUntil: now - 1 });
  });
  const page = await t.query(api.retention.listProjectsForRetention, { jobSecret: SECRET });
  expect(page.projects[0]).toMatchObject({ projectId, hasKeptRuns: true });
  expect(await t.query(api.retention.listKeptRunIds, { jobSecret: SECRET, projectId })).toEqual({ runIds: ["kept"], continueCursor: null });
  await expect(t.query(api.retention.listKeptRunIds, { jobSecret: "wrong", projectId })).rejects.toThrow("unauthorized");
});

const setExperimentWindow = (t: T, projectId: Id<"projects">) => t.run((ctx) => ctx.db.patch(projectId, { experimentRetentionDays: 14 }));

async function addExperiment(t: T, projectId: Id<"projects">, createdAt: number, results: number) {
  return t.run(async (ctx) => {
    const datasetId = await ctx.db.insert("datasets", { projectId, name: `d${createdAt}`, createdBy: "owner", createdAt, updatedAt: createdAt });
    const datasetItemId = await ctx.db.insert("datasetItems", { projectId, datasetId, input: "q", createdAt });
    const experimentId = await ctx.db.insert("experiments", { projectId, datasetId, name: "e", status: "completed", createdBy: "owner", createdAt });
    for (let i = 0; i < results; i++) await ctx.db.insert("experimentResults", { projectId, experimentId, datasetItemId, output: "a", createdAt });
    return { experimentId, datasetId };
  });
}
const rows = (t: T, table: "experiments" | "experimentResults") => t.run(async (ctx) => (await ctx.db.query(table).collect()).length);

test("old experiments go with their results; newer ones, other projects and suites stay", async () => {
  const { t, projectId } = await setup();
  const other = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkUserId: "x" }));
  await setExperimentWindow(t, projectId);
  const old = await addExperiment(t, projectId, CUTOFF - 1, 3);
  await addExperiment(t, projectId, CUTOFF, 2);
  await addExperiment(t, other, CUTOFF - 1, 1);
  const suiteId = await t.run((ctx) =>
    ctx.db.insert("evaluationSuites", { projectId, name: "s", datasetId: old.datasetId, evaluatorIds: [], baselineExperimentId: old.experimentId, active: true, createdBy: "owner", createdAt: 1, updatedAt: 1 }),
  );

  const result = await t.mutation(api.retention.purgeExperiments, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(result).toEqual({ deleted: 4, hasMore: false });
  expect(await rows(t, "experiments")).toBe(2);
  expect(await rows(t, "experimentResults")).toBe(3);
  const suite = await t.run((ctx) => ctx.db.get(suiteId));
  expect(suite).not.toBeNull();
  expect(suite?.baselineExperimentId).toBeUndefined();
});

test("a large experiment is removed over several rounds, results before the experiment", async () => {
  const { t, projectId } = await setup();
  await setExperimentWindow(t, projectId);
  await addExperiment(t, projectId, CUTOFF - 1, 501);
  const first = await t.mutation(api.retention.purgeExperiments, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(first).toEqual({ deleted: 500, hasMore: true });
  expect(await rows(t, "experiments")).toBe(1);
  const second = await t.mutation(api.retention.purgeExperiments, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(second).toEqual({ deleted: 2, hasMore: false });
  expect(await rows(t, "experiments")).toBe(0);
  expect(await rows(t, "experimentResults")).toBe(0);
});

test("only the retention job may purge experiments", async () => {
  const { t, projectId } = await setup();
  await addExperiment(t, projectId, CUTOFF - 1, 1);
  await expect(t.withIdentity({ subject: "owner" }).mutation(api.retention.purgeExperiments, { projectId, olderThan: CUTOFF, jobSecret: "wrong" })).rejects.toThrow("Retention job unauthorized");
  expect(await rows(t, "experiments")).toBe(1);
});

test("experiment retention is checked, capped by the plan and cleared with null", async () => {
  const { t, projectId } = await setup();
  const owner = t.withIdentity({ subject: "owner" });
  await expect(owner.mutation(api.projects.updateProject, { projectId, experimentRetentionDays: 0 })).rejects.toThrow("between 1 and 3650");
  await expect(owner.mutation(api.projects.updateProject, { projectId, experimentRetentionDays: 31 })).rejects.toThrow("30 days at most");
  await owner.mutation(api.projects.updateProject, { projectId, experimentRetentionDays: 14, retentionDays: 7 });
  expect(await t.run((ctx) => ctx.db.get(projectId))).toMatchObject({ experimentRetentionDays: 14, retentionDays: 7 });
  const listed = await t.query(api.retention.listProjectsForRetention, { jobSecret: SECRET });
  expect(listed.projects[0]).toMatchObject({ retentionDays: 7, experimentRetentionDays: 14 });
  await owner.mutation(api.projects.updateProject, { projectId, experimentRetentionDays: null });
  expect(await t.run((ctx) => ctx.db.get(projectId))).not.toHaveProperty("experimentRetentionDays");
});

test("a locked window can only be changed by an organization admin, and only they can lock it", async () => {
  const { t, projectId } = await setup();
  // The project's creator is a plain member of its organization.
  const creator = t.withIdentity({ subject: "owner", org_id: "org", org_role: "org:member" });
  const orgAdmin = t.withIdentity({ subject: "boss", org_id: "org", org_role: "org:admin" });
  await creator.mutation(api.projects.updateProject, { projectId, retentionDays: 20 });
  await expect(creator.mutation(api.projects.setRetentionLock, { projectId, locked: true })).rejects.toThrow("Only an organization admin");

  await orgAdmin.mutation(api.projects.setRetentionLock, { projectId, locked: true });
  expect(await creator.query(api.projects.getProjectForAdmin, { projectId })).toMatchObject({ retentionLocked: true, canLockRetention: false });
  await expect(creator.mutation(api.projects.updateProject, { projectId, retentionDays: 5 })).rejects.toThrow("locked by an organization admin");
  await expect(creator.mutation(api.projects.updateProject, { projectId, experimentRetentionDays: 5 })).rejects.toThrow("locked by an organization admin");
  // Resending the same window with other settings still saves.
  await creator.mutation(api.projects.updateProject, { projectId, retentionDays: 20, name: "Renamed" });
  await orgAdmin.mutation(api.projects.updateProject, { projectId, retentionDays: 5 });
  expect(await t.run((ctx) => ctx.db.get(projectId))).toMatchObject({ name: "Renamed", retentionDays: 5, retentionLocked: true });

  await orgAdmin.mutation(api.projects.setRetentionLock, { projectId, locked: false });
  await creator.mutation(api.projects.updateProject, { projectId, retentionDays: 3 });
  const audit = await t.run((ctx) => ctx.db.query("auditLogs").collect());
  expect(audit.map((row) => row.summary)).toEqual(expect.arrayContaining(["Retention locked", "Retention unlocked"]));
});

test("on a personal project the owner may lock retention", async () => {
  const { t } = await setup();
  const personal = await t.run((ctx) => ctx.db.insert("projects", { name: "Mine", clerkUserId: "solo" }));
  await t.withIdentity({ subject: "solo" }).mutation(api.projects.setRetentionLock, { projectId: personal, locked: true });
  expect(await t.run((ctx) => ctx.db.get(personal))).toMatchObject({ retentionLocked: true });
});

/** The clock is frozen while rows are added, because a row's age is the moment Convex stored it. Add older rows first. */
async function at<R>(ms: number, work: () => Promise<R>) {
  vi.useFakeTimers({ toFake: ["Date"], now: ms });
  try { return await work(); } finally { vi.useRealTimers(); }
}
const OLD = CUTOFF - 5 * 86_400_000;
/** A project that is older than all its rows. */
const oldSetup = () => at(OLD - 86_400_000, setup);
const NEW = CUTOFF + 5 * 86_400_000;

/** One run with everything that can belong to it: what the clean-up removes and what people made. */
async function addFullRun(t: T, projectId: Id<"projects">, runId: string, when: number, options: { keepUntil?: number; withoutRun?: boolean } = {}) {
  await at(when, () => t.run(async (ctx) => {
    const { keepUntil, withoutRun } = options;
    if (!withoutRun) await ctx.db.insert("agentRuns", { runId, status: "failed", spanCount: 1, totalCostUsd: 0, projectId, createdAt: iso(when), startedAt: iso(when), keepUntil });
    if (keepUntil) await ctx.db.insert("keptRuns", { projectId, runId, keepUntil });
    const evaluatorId = await ctx.db.insert("evaluators", { projectId, name: "Judge", type: "llm_judge", criteria: "c", active: true, createdBy: "owner", createdAt: when, updatedAt: when });
    await ctx.db.insert("alerts", { projectId, runId, type: "run_failed", message: "customer text", triggeredAt: iso(when), state: "active" });
    const jobId = await ctx.db.insert("evaluationJobs", { projectId, mode: "online", status: "completed", traceId: runId, itemCount: 1, completedCount: 1, failedCount: 1, createdBy: "system", createdAt: when });
    await ctx.db.insert("evaluationResults", { projectId, jobId, evaluatorId, evaluatorVersion: 1, traceId: runId, value: 0, dataType: "numeric", status: "failed", explanation: "customer text", createdAt: when });
    const score = { projectId, traceId: runId, name: "Judge", value: 0, dataType: "numeric" as const, createdAt: when };
    await ctx.db.insert("scores", { ...score, source: "llm", comment: "customer text", createdBy: "system" });
    await ctx.db.insert("scores", { ...score, source: "human", createdBy: "owner" });
    await ctx.db.insert("scores", { ...score, source: "user", createdBy: "api" });
    const item = { projectId, traceId: runId, status: "queued" as const, notes: "customer text", createdAt: when };
    await ctx.db.insert("annotations", { ...item, createdBy: "system", updatedBy: "system" });
    // From before the last writer was saved, so nobody can tell whether someone edited it.
    await ctx.db.insert("annotations", { ...item, createdBy: "system" });
    await ctx.db.insert("annotations", { ...item, createdBy: "owner" });
    await ctx.db.insert("annotations", { ...item, createdBy: "system", status: "completed", label: "bad" });
    const givenBack = await ctx.db.insert("annotations", { ...item, createdBy: "system", updatedBy: "system" });
    await ctx.db.insert("annotationReviews", { projectId, annotationId: givenBack, reviewerId: "ann", reviewerName: "Ann", notes: "mine", status: "assigned", createdAt: when, updatedAt: when });
    await ctx.db.insert("comments", { projectId, runId, spanId: "s", userId: "owner", userName: "O", content: "note", createdAt: when });
    await ctx.db.insert("evaluationFeedback", { projectId, traceId: runId, kind: "text", value: "thanks", createdAt: when });
    await ctx.db.insert("traceSummaries", { projectId, runId, intent: "customer text", sentiment: "s", outcome: "o", issues: [] });
    await ctx.db.insert("runSpanCache", { projectId, runId, spans: [], updatedAt: when, source: "test" });
  }));
}

/** Every row in the database, so "untouched" means identical and not just the same number. */
const ALL = [...LINKED_TABLES, "agentRuns", "keptRuns", "comments", "evaluationFeedback", "annotationReviews", "evaluators", "alertRules", "costBudgets", "datasetItems"] as const;
const snapshot = (t: T, wanted: (row: { projectId?: string; runId?: string; traceId?: string }) => boolean) =>
  t.run(async (ctx) => Object.fromEntries(await Promise.all(ALL.map(async (table) => [table, (await ctx.db.query(table).collect()).filter(wanted)] as const))));
const sizes = (rows: Record<string, unknown[]>) => Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length).map(([table, list]) => [table, list.length]));

/** What the daily job does for one project (src/lib/retention-job.ts), and what it would report. */
async function clean(t: T, projectId: Id<"projects">, olderThan = CUTOFF, maxRounds = 200) {
  const linked: Record<string, number> = {};
  const add = (table: string, rows: number) => { if (rows) linked[table] = (linked[table] ?? 0) + rows; };
  for (const table of SWEPT_TABLES) add(table, await sweep(t, projectId, table, olderThan));
  for (let round = 0; round < maxRounds; round++) {
    const result = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan, jobSecret: SECRET });
    for (const [table, rows] of Object.entries(result.linked)) add(table, rows as number);
    if (!result.hasMore) break;
  }
  return linked;
}
const switchOn = () => vi.stubEnv("UNCOIL_RETENTION_LINKED", "delete");
afterEach(() => { vi.unstubAllEnvs(); });

const REMOVED = { alerts: 1, evaluationResults: 1, evaluationJobs: 1, scores: 1, annotations: 1, traceSummaries: 1 };
const MADE_BY_PEOPLE = { scores: 2, annotations: 4, comments: 1, evaluationFeedback: 1 };

test("with the switch on, an old run goes with everything that belongs to it and leaves what people made", async () => {
  const { t, projectId } = await oldSetup();
  const otherId = await at(OLD, () => t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "x" })));
  const later = Date.now() + 86_400_000;
  await addFullRun(t, projectId, "old", OLD);
  await addFullRun(t, projectId, "kept", OLD, { keepUntil: later });
  await addFullRun(t, projectId, "gone", OLD, { withoutRun: true });
  // Same run ids in a project whose clean-up is not running.
  await addFullRun(t, otherId, "old", OLD);
  await addFullRun(t, otherId, "gone", OLD, { withoutRun: true });
  await addFullRun(t, projectId, "new", NEW);
  // The old run was opened again yesterday, which saved a fresh copy of it.
  await t.run(async (ctx) => {
    const copy = await ctx.db.query("runSpanCache").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", "old")).unique();
    await ctx.db.patch(copy!._id, { updatedAt: NEW });
    // A kept run's old copy goes too: it is made again from the stored steps when someone opens the run.
    const keptCopy = await ctx.db.query("runSpanCache").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", "kept")).unique();
    await ctx.db.patch(keptCopy!._id, { updatedAt: NEW });
  });
  const stays = (row: { projectId?: string; runId?: string; traceId?: string }) => row.projectId === otherId || ["new", "kept"].includes(row.runId ?? row.traceId ?? "");
  const before = await snapshot(t, stays);
  expect(before.alerts).toHaveLength(4);

  switchOn();
  const linked = await clean(t, projectId);

  expect(linked).toEqual({ ...Object.fromEntries(Object.entries(REMOVED).map(([table, rows]) => [table, rows * 2])), runSpanCache: 1 });
  expect(await snapshot(t, stays)).toEqual(before);
  for (const runId of ["old", "gone"]) {
    expect(sizes(await snapshot(t, (row) => row.projectId === projectId && (row.runId ?? row.traceId) === runId)), runId).toEqual(MADE_BY_PEOPLE);
  }
  // Nothing is left to do.
  expect(await clean(t, projectId)).toEqual({});
});

test("with the switch off the same records are only counted, and the count is what the switch then removes", async () => {
  const fill = async () => {
    const { t, projectId } = await oldSetup();
    // Enough runs that a call ends in the middle of the list.
    for (let i = 0; i < 100; i++) await addFullRun(t, projectId, `old-${i}`, OLD);
    await addFullRun(t, projectId, "gone", OLD, { withoutRun: true });
    await addFullRun(t, projectId, "new", NEW);
    return { t, projectId };
  };
  const off = await fill();
  const linkedOnly = (rows: Record<string, unknown[]>) => Object.fromEntries(SWEPT_TABLES.map((table) => [table, rows[table]]));
  const before = linkedOnly(await snapshot(off.t, () => true));
  for (const value of ["", "count", "true", "DELETE"]) {
    vi.stubEnv("UNCOIL_RETENTION_LINKED", value);
    await sweep(off.t, off.projectId, "alerts");
  }
  vi.unstubAllEnvs();
  // Runs go on the first day, and what they leave behind is counted from the next.
  expect(await clean(off.t, off.projectId)).toMatchObject({ alerts: 1, traceSummaries: 1 });
  const counted = await clean(off.t, off.projectId);
  expect(counted).toMatchObject({ alerts: 101, traceSummaries: 101 });
  expect(linkedOnly(await snapshot(off.t, () => true))).toEqual(before);
  expect(await count(off.t, "agentRuns")).toBe(1);

  const on = await fill();
  switchOn();
  expect(await clean(on.t, on.projectId)).toEqual(counted);
  // Records counted while the switch was off are found again by the sweep, although their run has gone since.
  expect(await clean(off.t, off.projectId)).toEqual(counted);
});

test("switching off midway stops the deleting, and the next run finishes the job without touching anything else", async () => {
  const { t, projectId } = await oldSetup();
  await at(OLD, () => t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "big", status: "failed", spanCount: 1, totalCostUsd: 0, projectId, createdAt: iso(OLD), startedAt: iso(OLD) });
    for (let i = 0; i < 700; i++) await ctx.db.insert("alerts", { projectId, runId: "big", type: `t${i}`, message: "m", triggeredAt: iso(OLD) });
    for (let i = 0; i < 450; i++) await ctx.db.insert("alerts", { projectId, runId: `gone${i}`, type: "run_failed", message: "m", triggeredAt: iso(OLD) });
  }));
  await addFullRun(t, projectId, "new", NEW);
  const isNew = (row: { runId?: string; traceId?: string }) => (row.runId ?? row.traceId) === "new";
  const before = await snapshot(t, isNew);
  const alerts = async () => (await snapshot(t, () => true)).alerts.length;

  switchOn();
  const first = await t.mutation(api.retention.sweepLinkedRecords, { projectId, olderThan: CUTOFF, jobSecret: SECRET, table: "alerts", cursor: null });
  // The first page holds alerts of the run that still exists, which wait for that run.
  expect(first).toMatchObject({ found: 0, continueCursor: expect.any(String) });
  expect(await sweep(t, projectId, "alerts")).toBe(450);
  // The run has more alerts than one call takes, so it stays until they are gone.
  expect(await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET })).toMatchObject({ deleted: 0, hasMore: true, linked: { alerts: 500 } });
  expect(await count(t, "agentRuns")).toBe(2);
  expect(await alerts()).toBe(201);

  vi.stubEnv("UNCOIL_RETENTION_LINKED", "");
  expect(await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET })).toMatchObject({ deleted: 1, linked: {}, linkedDeleted: false });
  expect(await alerts()).toBe(201);

  switchOn();
  expect(await clean(t, projectId)).toEqual({ alerts: 200 });
  expect(await snapshot(t, isNew)).toEqual(before);
  expect(await alerts()).toBe(1);
});

test("alerts of a rule that is still firing, a monitor still running or a budget still over stay, and closed ones of the same age go", async () => {
  const { t, projectId } = await oldSetup();
  const now = Date.now();
  const month = periodBounds("month", now).key;
  await at(OLD, () => t.run(async (ctx) => {
    const rule = { projectId, name: "Errors", metric: "failed_runs" as const, threshold: 1, windowMinutes: 60, emailTo: [], enabled: true, createdBy: "owner", createdAt: OLD, updatedAt: OLD };
    const firing = await ctx.db.insert("alertRules", { ...rule, state: "firing" });
    const calm = await ctx.db.insert("alertRules", { ...rule, state: "ok" });
    const budgetId = await ctx.db.insert("costBudgets", { projectId, name: "B", period: "month", limitUsd: 1, warnAtPercent: 80, emailTo: [], enabled: true, overPeriod: month, createdBy: "owner", createdAt: OLD, updatedAt: OLD });
    const alert = (runId: string, message: string, extra = {}) => ctx.db.insert("alerts", { projectId, runId, type: "x", message, triggeredAt: iso(OLD), state: "active", ...extra });
    await alert("rule:1", "stays: firing", { ruleId: firing });
    await alert("rule:2", "goes: closed", { ruleId: firing, state: "resolved" });
    await alert("rule:3", "goes: rule is calm", { ruleId: calm });
    await alert(`budget:${budgetId}:${month}:over`, "stays: over this month");
    await alert(`budget:${budgetId}:2020-01:over`, "goes: earlier month");
    await alert("budget:nonsense", "goes: no such budget");
    const monitor = { projectId, name: "M", scoreName: "J", aggregation: "failure_rate" as const, threshold: 0.5, windowMinutes: 60, minSamples: 1, severity: "warning" as const, createdBy: "owner", createdAt: OLD, updatedAt: OLD };
    const running = await ctx.db.insert("evaluationMonitors", { ...monitor, active: true });
    const stopped = await ctx.db.insert("evaluationMonitors", { ...monitor, active: false });
    await alert(`eval-monitor:${running}:1:gpt`, "stays: scores still bad");
    await alert(`eval-monitor-recovery:${running}:1`, "goes: recovered");
    await alert(`eval-monitor:${stopped}:1`, "goes: monitor stopped");
    await alert("again", "stays: went off again since", { triggeredAt: iso(NEW) });
  }));
  switchOn();
  expect(await sweep(t, projectId, "alerts")).toBe(6);
  const left = await t.run((ctx) => ctx.db.query("alerts").collect());
  expect(left.map((alert) => alert.message)).toEqual(["stays: firing", "stays: over this month", "stays: scores still bad", "stays: went off again since"]);
});

test("results and jobs of tests on a dataset stay, whatever their age", async () => {
  const { t, projectId } = await oldSetup();
  await at(OLD, () => t.run(async (ctx) => {
    const datasetId = await ctx.db.insert("datasets", { projectId, name: "d", createdBy: "owner", createdAt: OLD, updatedAt: OLD });
    const datasetItemId = await ctx.db.insert("datasetItems", { projectId, datasetId, input: "q", createdAt: OLD });
    const evaluatorId = await ctx.db.insert("evaluators", { projectId, name: "J", type: "code", criteria: "c", active: true, createdBy: "owner", createdAt: OLD, updatedAt: OLD });
    const jobId = await ctx.db.insert("evaluationJobs", { projectId, mode: "offline", status: "completed", itemCount: 1, completedCount: 1, failedCount: 0, createdBy: "owner", createdAt: OLD });
    await ctx.db.insert("evaluationResults", { projectId, jobId, evaluatorId, evaluatorVersion: 1, datasetItemId, value: true, dataType: "boolean", status: "passed", createdAt: OLD });
    await ctx.db.insert("scores", { projectId, datasetItemId, name: "J", value: true, dataType: "boolean", source: "code", createdBy: "system", createdAt: OLD });
  }));
  const before = await snapshot(t, () => true);
  switchOn();
  expect(await clean(t, projectId)).toEqual({});
  expect(await snapshot(t, () => true)).toEqual(before);
});

test("the sweep needs the job secret, also from the project's owner", async () => {
  const { t, projectId } = await oldSetup();
  await addFullRun(t, projectId, "gone", OLD, { withoutRun: true });
  switchOn();
  await expect(t.withIdentity({ subject: "owner" }).mutation(api.retention.sweepLinkedRecords, { projectId, olderThan: CUTOFF, jobSecret: "wrong", table: "alerts", cursor: null })).rejects.toThrow("Retention job unauthorized");
  expect((await snapshot(t, () => true)).alerts).toHaveLength(1);
});

const DAY = 86_400_000;
/** The cutoff the job worked out from a 30-day window before the project changed. */
const jobCutoff = () => Date.now() - 30 * DAY;
const everything = (t: T) => snapshot(t, () => true);

test("a plan or window that changed after the job started counts in every batch, and the earlier cutoff wins", async () => {
  switchOn();
  const when = Date.now() - 40 * DAY;
  const changes: [string, { planTier: "free" | "pro" | "enterprise"; retentionDays?: number }, boolean][] = [
    ["moved to Pro", { planTier: "pro" }, true],
    ["no limit any more", { planTier: "enterprise" }, true],
    ["a longer window of its own", { planTier: "enterprise", retentionDays: 60 }, true],
    ["a shorter window waits for the next job", { planTier: "pro", retentionDays: 35 }, false],
    ["still Free", { planTier: "free" }, false],
  ];
  for (const [label, change, stays] of changes) {
    const { t, projectId } = await at(when - DAY, setup);
    await addFullRun(t, projectId, "old", when);
    await addFullRun(t, projectId, "gone", when, { withoutRun: true });
    await addSession(t, projectId, "s", iso(when));
    const olderThan = jobCutoff();
    await t.run((ctx) => ctx.db.patch(projectId, change));
    const before = await everything(t);
    const removed = await clean(t, projectId, olderThan);
    if (stays) {
      expect(removed, label).toEqual({});
      expect(await everything(t), label).toEqual(before);
    } else expect(removed, label).toMatchObject({ alerts: 2, traceSummaries: 2 });
    expect(await count(t, "sessions"), label).toBe(stays ? 1 : 0);
  }
});

test("a run on the list of kept runs stays although its own mark is missing, and gets the mark back", async () => {
  const { t, projectId } = await oldSetup();
  const keepUntil = Date.now() + DAY;
  await addFullRun(t, projectId, "kept", OLD, { keepUntil });
  await addFullRun(t, projectId, "old", OLD);
  await t.run(async (ctx) => {
    const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", "kept")).unique();
    await ctx.db.patch(run!._id, { keepUntil: undefined });
  });
  const linkedToKept = async () => ({ ...(await snapshot(t, (row) => (row.runId ?? row.traceId) === "kept")), agentRuns: [], runSpanCache: [] });
  const before = await linkedToKept();
  switchOn();
  await clean(t, projectId);
  expect(await linkedToKept()).toEqual(before);
  expect(await t.run((ctx) => ctx.db.query("agentRuns").collect())).toMatchObject([{ runId: "kept", keepUntil }]);
});

test("a note a person saved on a waiting review item stays, and so does a job a person started for a run", async () => {
  const { t, projectId } = await oldSetup();
  await at(OLD, () => t.run(async (ctx) => {
    for (const runId of ["old", "gone"]) {
      if (runId === "old") await ctx.db.insert("agentRuns", { runId, status: "failed", spanCount: 1, totalCostUsd: 0, projectId, createdAt: iso(OLD), startedAt: iso(OLD) });
      await ctx.db.insert("annotations", { projectId, traceId: runId, status: "queued", notes: "from the check", createdBy: "system", updatedBy: "system", createdAt: OLD });
      const job = { projectId, mode: "online" as const, status: "completed" as const, traceId: runId, itemCount: 1, completedCount: 1, failedCount: 0, createdAt: OLD };
      for (const createdBy of ["system", "coding-agent", "owner"]) await ctx.db.insert("evaluationJobs", { ...job, createdBy });
    }
  }));
  const items = await t.run((ctx) => ctx.db.query("annotations").collect());
  for (const item of items) await t.withIdentity({ subject: "owner" }).mutation(api.annotations.update, { projectId, annotationId: item._id, status: "queued", notes: "my own words" });
  switchOn();
  expect(await clean(t, projectId)).toEqual({ evaluationJobs: 4 });
  const left = await everything(t);
  expect(left.annotations.map((item) => (item as { notes?: string }).notes)).toEqual(["my own words", "my own words"]);
  expect(left.evaluationJobs.map((job) => (job as { createdBy: string }).createdBy)).toEqual(["owner", "owner"]);
});

test("a run with megabytes of notes from people does not hold up the runs behind it", async () => {
  const { t, projectId } = await oldSetup();
  await at(OLD, () => t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "talked about", status: "failed", spanCount: 1, totalCostUsd: 0, projectId, createdAt: iso(OLD), startedAt: iso(OLD) });
    const item = { projectId, traceId: "talked about", status: "queued" as const, createdAt: OLD };
    for (let i = 0; i < 6; i++) await ctx.db.insert("annotations", { ...item, notes: "x".repeat(500_000), createdBy: "owner" });
    await ctx.db.insert("annotations", { ...item, notes: "from the check", createdBy: "system", updatedBy: "system" });
  }));
  await addFullRun(t, projectId, "behind", OLD + 1);
  switchOn();
  expect(await clean(t, projectId, CUTOFF, 3)).toMatchObject({ alerts: 1, traceSummaries: 1 });
  expect(await count(t, "agentRuns")).toBe(0);
  // The check's item sat behind the notes. The next day's sweep finds it, and the notes stay.
  expect(await clean(t, projectId)).toEqual({ annotations: 1 });
  expect((await everything(t)).annotations.filter((item) => (item as { traceId?: string }).traceId === "talked about")).toHaveLength(6);
});

test("a plan or window that changed after the job listed the projects counts when runs and experiments are deleted", async () => {
  const day = 86_400_000;
  const when = Date.now() - 40 * day;
  const olderThan = Date.now() - 30 * day;
  const changes: [string, { planTier: "free" | "pro" | "enterprise"; retentionDays?: number; experimentRetentionDays?: number }, { runs: number; experiments: number }][] = [
    ["moved to Pro with a longer window for experiments", { planTier: "pro", experimentRetentionDays: 60 }, { runs: 1, experiments: 1 }],
    ["no limit any more", { planTier: "enterprise", experimentRetentionDays: undefined }, { runs: 1, experiments: 1 }],
    ["a longer window of its own", { planTier: "enterprise", retentionDays: 60 }, { runs: 1, experiments: 0 }],
    ["still Free", { planTier: "free" }, { runs: 0, experiments: 0 }],
  ];
  for (const [label, change, left] of changes) {
    const { t, projectId } = await setup();
    await t.run((ctx) => ctx.db.patch(projectId, { planTier: "free", experimentRetentionDays: 30 }));
    await addRun(t, projectId, "old", { createdAt: iso(when), startedAt: iso(when) });
    await addSession(t, projectId, "s", iso(when));
    await addExperiment(t, projectId, when, 2);
    await t.run((ctx) => ctx.db.patch(projectId, change));
    await t.mutation(api.retention.purgeProjectData, { projectId, olderThan, jobSecret: SECRET });
    await t.mutation(api.retention.purgeExperiments, { projectId, olderThan, jobSecret: SECRET });
    expect({ runs: await count(t, "agentRuns"), experiments: await rows(t, "experiments") }, label).toEqual(left);
    expect(await count(t, "sessions"), label).toBe(left.runs);
  }
  // A window that got shorter since waits for the next job.
  const { t, projectId } = await setup();
  await t.run((ctx) => ctx.db.patch(projectId, { retentionDays: 1 }));
  await addRun(t, projectId, "recent", { createdAt: iso(Date.now() - 5 * day), startedAt: iso(Date.now() - 5 * day) });
  await t.mutation(api.retention.purgeProjectData, { projectId, olderThan, jobSecret: SECRET });
  expect(await count(t, "agentRuns")).toBe(1);
});

test("the current settings need the job secret and leave out projects that are gone", async () => {
  const { t, projectId } = await setup();
  const gone = await t.run((ctx) => ctx.db.insert("projects", { name: "Gone", clerkUserId: "x" }));
  await t.run((ctx) => ctx.db.delete(gone));
  await t.run((ctx) => ctx.db.patch(projectId, { planTier: "team", retentionDays: 45 }));
  await expect(t.withIdentity({ subject: "owner" }).query(api.retention.currentRetentionSettings, { projectIds: [projectId], jobSecret: "wrong" })).rejects.toThrow("Retention job unauthorized");
  expect(await t.query(api.retention.currentRetentionSettings, { projectIds: [gone, projectId], jobSecret: SECRET })).toMatchObject([{ projectId, planTier: "team", retentionDays: 45, hasKeptRuns: false }]);
});
