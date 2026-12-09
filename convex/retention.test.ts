import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { isJobAuthorized } from "./retention";
import schema from "./schema";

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

  expect(result).toEqual({ deleted: 3, hasMore: false });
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
  });
});

test("a full batch of 500 reports hasMore, and repeated calls drain the table and stop", async () => {
  const { t, projectId } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 520; i++) {
      await ctx.db.insert("runSpanCache", { projectId, runId: `r${i}`, spans: [], updatedAt: CUTOFF - 1, source: "test" });
    }
  });

  const first = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(first).toEqual({ deleted: 500, hasMore: true });

  const second = await t.mutation(api.retention.purgeProjectData, { projectId, olderThan: CUTOFF, jobSecret: SECRET });
  expect(second).toEqual({ deleted: 20, hasMore: false });
  expect(await count(t, "runSpanCache")).toBe(0);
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

  expect(result).toEqual({ deleted: 3, hasMore: false });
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

  expect(result).toEqual({ deleted: 2, hasMore: false });
  const runs = await t.run((ctx) => ctx.db.query("agentRuns").collect());
  expect(runs).toHaveLength(500);
  expect(runs.every((run) => run.runId.startsWith("kept"))).toBe(true);
  expect(await t.run(async (ctx) => (await ctx.db.query("keptRuns").collect()).length)).toBe(500);
});

test("the job learns which projects keep runs and gets exactly their kept run ids", async () => {
  const { t, projectId } = await setup();
  const now = Date.now();
  await t.run(async (ctx) => {
    await ctx.db.insert("agentRuns", { runId: "kept", status: "failed", spanCount: 1, totalCostUsd: 0, projectId, startedAt: iso(CUTOFF), keepUntil: now + 60_000 });
    await ctx.db.insert("agentRuns", { runId: "lapsed", status: "failed", spanCount: 1, totalCostUsd: 0, projectId, startedAt: iso(CUTOFF), keepUntil: now - 1 });
    await ctx.db.insert("agentRuns", { runId: "plain", status: "failed", spanCount: 1, totalCostUsd: 0, projectId, startedAt: iso(CUTOFF) });
  });
  const page = await t.query(api.retention.listProjectsForRetention, { jobSecret: SECRET });
  expect(page.projects[0]).toMatchObject({ projectId, hasKeptRuns: true });
  expect(await t.query(api.retention.listKeptRunIds, { jobSecret: SECRET, projectId })).toEqual(["kept"]);
  await expect(t.query(api.retention.listKeptRunIds, { jobSecret: "wrong", projectId })).rejects.toThrow("unauthorized");
});
