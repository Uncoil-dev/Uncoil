import assert from "node:assert/strict";
import { register } from "node:module";
import test, { beforeEach } from "node:test";

// retention-job.ts imports path-aliased modules that plain Node cannot resolve, so a resolve
// hook swaps Convex and ClickHouse for stubs that record calls on globalThis and maps
// @/lib/retention to the real file.
const root = new URL("../", import.meta.url).pathname;
const stubs: Record<string, string> = {
  "convex/_generated/api": `
    export const api = {
      retention: { listProjectsForRetention: "retention.list", listKeptRunIds: "retention.kept", currentRetentionSettings: "retention.current", purgeProjectData: "retention.purge", sweepLinkedRecords: "retention.sweep", purgeExperiments: "retention.experiments" },
    };`,
  "@/lib/convex": `
    export const getConvexClient = () => ({
      query: async (name, args) => {
        globalThis.__calls.push(["query", name, args]);
        if (name === "retention.kept") return globalThis.__kept(args);
        if (name === "retention.current") return globalThis.__current(args);
        return globalThis.__pages[args.cursor ?? "start"];
      },
      mutation: async (name, args) => {
        globalThis.__calls.push(["mutation", name, args]);
        if (name === "retention.sweep") return globalThis.__sweep(args);
        return { linked: {}, linkedDeleted: false, ...globalThis.__purge(args) };
      },
    });`,
  "@/lib/finish-project-deletions": `
    export const finishProjectDeletions = async (_convex, jobSecret, now) => { globalThis.__calls.push(["deletions", jobSecret, now]); return globalThis.__unfinished; };`,
  "@/lib/tinybird": `
    export const purgeExpiredAnalytics = async (ids, days, kept) => { globalThis.__calls.push(["analytics", ids, days, ...(kept?.length ? [kept] : [])]); };`,
};
const hooks = `
  const stubs = ${JSON.stringify(stubs)};
  export async function resolve(specifier, context, next) {
    if (specifier in stubs) {
      return { url: "data:text/javascript," + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    if (specifier === "@/lib/retention") return next("file://${root}lib/retention.ts", context);
    return next(specifier, context);
  }`;
register("data:text/javascript," + encodeURIComponent(hooks));

type Project = { projectId: string; planTier?: string; retentionDays?: number; experimentRetentionDays?: number; hasKeptRuns?: boolean };
type Page = { projects: Project[]; continueCursor: string | null };
const g = globalThis as unknown as {
  __calls: unknown[][];
  __pages: Record<string, Page>;
  __kept: (args: { projectId: string; cursor: string | null }) => { runIds: string[]; continueCursor: string | null };
  __unfinished: number;
  __purge: (args: { projectId: string; olderThan: number }) => { deleted: number; hasMore: boolean; linked?: Record<string, number>; linkedDeleted?: boolean };
  __sweep: (args: { projectId: string; olderThan: number; table: string; cursor: string | null }) => { found: number; continueCursor: string | null };
  __current: (args: { projectIds: string[] }) => Project[];
};
const { runRetention } = await import("./retention-job.ts");

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 31);

beforeEach(() => {
  g.__calls = [];
  g.__pages = { start: { projects: [], continueCursor: null } };
  g.__kept = () => ({ runIds: [], continueCursor: null });
  // Nothing changes while the job runs, unless a test says so.
  g.__current = ({ projectIds }) => Object.values(g.__pages).flatMap((page) => page.projects).filter((project) => projectIds.includes(project.projectId));
  g.__purge = () => ({ deleted: 0, hasMore: false });
  g.__sweep = () => ({ found: 0, continueCursor: null });
  g.__unfinished = 0;
});

const callsOf = (kind: string) => g.__calls.filter((c) => c[0] === kind);
const purges = () => callsOf("mutation").filter((c) => c[1] !== "retention.sweep");
const sweeps = () => callsOf("mutation").filter((c) => c[1] === "retention.sweep").map((c) => c[2] as { projectId: string; olderThan: number; jobSecret: string; table: string; cursor: string | null });

test("pages through every project and purges analytics once per retention length", async () => {
  g.__pages = {
    start: { projects: [{ projectId: "a", planTier: "free" }, { projectId: "b", planTier: "pro" }], continueCursor: "next" },
    next: { projects: [{ projectId: "c", planTier: "free" }, { projectId: "d", planTier: "enterprise" }], continueCursor: null },
  };
  const result = await runRetention("secret", NOW);

  assert.deepEqual(callsOf("query").filter((c) => c[1] === "retention.list").map((c) => c[2]), [{ jobSecret: "secret", cursor: null }, { jobSecret: "secret", cursor: "next" }]);
  assert.deepEqual(callsOf("analytics").map((c) => c.slice(1)), [[["a", "c"], 30], [["b"], 90]]);
  assert.deepEqual(result, { projects: 4, analyticsGroups: 2, deleted: 0, hasMore: false, linked: {}, linkedDeleted: false });
});

test("purges Convex data older than each project's limit and skips unlimited projects", async () => {
  g.__pages = {
    start: {
      projects: [{ projectId: "a", planTier: "free" }, { projectId: "b", planTier: "team", retentionDays: 14 }, { projectId: "d", planTier: "enterprise" }],
      continueCursor: null,
    },
  };
  g.__purge = () => ({ deleted: 3, hasMore: false });
  const result = await runRetention("secret", NOW);

  assert.deepEqual(purges().map((c) => [c[1], c[2]]), [
    ["retention.purge", { projectId: "a", olderThan: NOW - 30 * DAY_MS, jobSecret: "secret" }],
    ["retention.purge", { projectId: "b", olderThan: NOW - 14 * DAY_MS, jobSecret: "secret" }],
  ]);
  assert.equal(result.deleted, 6);
  assert.equal(result.hasMore, false);
});

test("keeps purging while a project has more data and stops after 200 rounds", async () => {
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free" }, { projectId: "b", planTier: "pro" }], continueCursor: null } };
  let roundsForA = 0;
  g.__purge = ({ projectId }) => {
    if (projectId === "a") return { deleted: 1, hasMore: ++roundsForA < 3 };
    return { deleted: 2, hasMore: true };
  };
  const result = await runRetention("secret", NOW);

  const perProject = (id: string) => purges().filter((c) => (c[2] as { projectId: string }).projectId === id).length;
  assert.equal(perProject("a"), 3);
  assert.equal(perProject("b"), 200);
  assert.equal(result.deleted, 3 + 400);
  assert.equal(result.hasMore, true);
});

test("does nothing when there are no projects", async () => {
  const result = await runRetention("secret", NOW);
  assert.equal(callsOf("analytics").length + callsOf("mutation").length, 0);
  assert.deepEqual(result, { projects: 0, analyticsGroups: 0, deleted: 0, hasMore: false, linked: {}, linkedDeleted: false });
});

test("the analytics delete names the runs each project keeps, across pages of kept ids", async () => {
  g.__pages = {
    start: {
      projects: [
        { projectId: "a", planTier: "free" },
        { projectId: "b", planTier: "free", hasKeptRuns: true },
        { projectId: "e", planTier: "enterprise", hasKeptRuns: true },
      ],
      continueCursor: null,
    },
  };
  g.__kept = ({ cursor }) => (cursor ? { runIds: ["run-2"], continueCursor: null } : { runIds: ["run-1"], continueCursor: "p2" });
  const result = await runRetention("secret", NOW);

  assert.deepEqual(callsOf("analytics").map((c) => c.slice(1)), [[["a", "b"], 30, [{ projectId: "b", runId: "run-1" }, { projectId: "b", runId: "run-2" }]]]);
  assert.equal(callsOf("query").filter((c) => c[1] === "retention.kept").length, 2);
  assert.equal(result.analyticsGroups, 1);
});

test("one failing project does not stop the others, and the job still reports the failure", async () => {
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free", hasKeptRuns: true }, { projectId: "b", planTier: "free" }, { projectId: "c", planTier: "team", retentionDays: 14 }], continueCursor: null } };
  g.__kept = () => { throw new Error("convex down"); };
  g.__purge = ({ projectId }) => { if (projectId === "b") throw new Error("too many reads"); return { deleted: 1, hasMore: false }; };

  await assert.rejects(runRetention("secret", NOW), /Retention finished with 2 failed steps/);
  // Project a is left out of the analytics delete because its kept runs are unknown.
  assert.deepEqual(callsOf("analytics").map((c) => c.slice(1)), [[["b"], 30], [["c"], 14]]);
  assert.deepEqual(purges().map((c) => (c[2] as { projectId: string }).projectId), ["a", "b", "c"]);
});

test("purges experiments only for projects that set a window, capped at the plan's history", async () => {
  g.__pages = {
    start: {
      projects: [
        { projectId: "keep", planTier: "free" },
        { projectId: "short", planTier: "pro", experimentRetentionDays: 14 },
        { projectId: "capped", planTier: "free", experimentRetentionDays: 365 },
        { projectId: "ent", planTier: "enterprise", experimentRetentionDays: 400 },
      ],
      continueCursor: null,
    },
  };
  await runRetention("secret", NOW);

  assert.deepEqual(callsOf("mutation").filter((c) => c[1] === "retention.experiments").map((c) => c[2]), [
    { projectId: "short", olderThan: NOW - 14 * DAY_MS, jobSecret: "secret" },
    { projectId: "capped", olderThan: NOW - 30 * DAY_MS, jobSecret: "secret" },
    { projectId: "ent", olderThan: NOW - 400 * DAY_MS, jobSecret: "secret" },
  ]);
});

test("sweeps every linked table on the project's own schedule, page by page, before its runs go", async () => {
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free" }, { projectId: "long", planTier: "enterprise", retentionDays: 400 }, { projectId: "all", planTier: "enterprise" }], continueCursor: null } };
  g.__sweep = ({ projectId, table, cursor }) => (projectId === "a" && table === "alerts" ? { found: 2, continueCursor: cursor ? null : "p2" } : { found: table === "runSpanCache" ? 5 : 0, continueCursor: null });
  g.__purge = ({ projectId }) => ({ deleted: 1, hasMore: false, linked: (projectId === "a" ? { alerts: 1, scores: 3 } : {}) as Record<string, number>, linkedDeleted: true });
  const result = await runRetention("secret", NOW);

  const tables = ["alerts", "evaluationResults", "evaluationJobs", "scores", "annotations", "traceSummaries", "runSpanCache"];
  assert.deepEqual(sweeps().filter((c) => c.projectId === "a").map((c) => [c.table, c.cursor]), [["alerts", null], ["alerts", "p2"], ...tables.slice(1).map((table) => [table, null])]);
  assert.ok(sweeps().every((c) => c.jobSecret === "secret" && c.olderThan === NOW - (c.projectId === "a" ? 30 : 400) * DAY_MS));
  assert.equal(sweeps().filter((c) => c.projectId === "all").length, 0);
  assert.deepEqual(callsOf("mutation").map((c) => c[1]).slice(0, 9), [...Array(8).fill("retention.sweep"), "retention.purge"]);
  // Two runs and ten old saved copies; the copies are not part of the count.
  assert.deepEqual([result.deleted, result.linked, result.linkedDeleted], [12, { alerts: 5, scores: 3 }, true]);
});

test("a table that cannot be swept is reported and does not stop the run clean-up", async () => {
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free" }], continueCursor: null } };
  g.__sweep = ({ table }) => { if (table === "scores") throw new Error("too many reads"); return { found: 0, continueCursor: null }; };

  await assert.rejects(runRetention("secret", NOW), /Retention finished with 1 failed step/);
  assert.equal(sweeps().length, 7);
  assert.equal(purges().length, 1);
});

test("waits and repeats a batch Convex refuses for going too fast, and gives up on any other error", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free" }], continueCursor: null } };
  g.__sweep = () => ({ found: 0, continueCursor: null });
  let refusals = 2;
  g.__purge = () => {
    if (refusals-- > 0) throw new Error('{"code":"TooManyWrites","message":"Too many writes per second"}');
    return { deleted: 4, hasMore: false };
  };
  const run = runRetention("secret", NOW);
  let finished = false;
  void run.finally(() => { finished = true; });
  while (!finished) {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(1000);
  }
  assert.equal((await run).deleted, 4);
  assert.equal(purges().length, 3);
});

test("steps are deleted by the plan and window a project has right before the delete", async () => {
  g.__pages = { start: { projects: ["upgraded", "unlimited", "longer", "shorter", "same", "gone"].map((projectId) => ({ projectId, planTier: "free", hasKeptRuns: true })), continueCursor: null } };
  g.__kept = ({ projectId }) => ({ runIds: [`kept-${projectId}`], continueCursor: null });
  g.__current = () => [
    { projectId: "upgraded", planTier: "pro" },
    { projectId: "unlimited", planTier: "enterprise" },
    { projectId: "longer", planTier: "enterprise", retentionDays: 60 },
    { projectId: "shorter", planTier: "free", retentionDays: 7 },
    { projectId: "same", planTier: "free" },
  ].map((project) => ({ ...project, hasKeptRuns: true }));
  await runRetention("secret", NOW);
  // A window that got shorter still uses the 30 days the job started with.
  assert.deepEqual(callsOf("analytics"), [["analytics", ["shorter", "same"], 30, [{ projectId: "shorter", runId: "kept-shorter" }, { projectId: "same", runId: "kept-same" }]]]);
});

test("no steps are deleted when the settings cannot be read again, and the job reports it", async () => {
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free" }], continueCursor: null } };
  g.__current = () => { throw new Error("convex down"); };
  await assert.rejects(runRetention("secret", NOW), /Retention finished with 1 failed step/);
  assert.equal(callsOf("analytics").length, 0);
});

test("one analytics delete covers at most 200 projects, so their settings fit in one read", async () => {
  g.__pages = { start: { projects: Array.from({ length: 450 }, (_, i) => ({ projectId: `p${i}`, planTier: "free" })), continueCursor: null } };
  await runRetention("secret", NOW);
  assert.deepEqual(callsOf("analytics").map((call) => (call[1] as string[]).length), [200, 200, 50]);
});

test("a run kept after the job listed its project is named in the delete", async () => {
  g.__pages = { start: { projects: [{ projectId: "a", planTier: "free", hasKeptRuns: false }, { projectId: "b", planTier: "free", hasKeptRuns: true }], continueCursor: null } };
  // Both people press Keep between the list and the delete.
  const kept: Record<string, string[]> = { a: [], b: ["earlier"] };
  g.__current = () => {
    kept.a.push("just kept");
    kept.b.push("also just kept");
    return [{ projectId: "a", planTier: "free", hasKeptRuns: true }, { projectId: "b", planTier: "free", hasKeptRuns: true }];
  };
  g.__kept = ({ projectId }) => ({ runIds: kept[projectId], continueCursor: null });
  await runRetention("secret", NOW);
  assert.deepEqual(callsOf("analytics"), [["analytics", ["a", "b"], 30, [{ projectId: "a", runId: "just kept" }, { projectId: "b", runId: "earlier" }, { projectId: "b", runId: "also just kept" }]]]);
});

test("finishes earlier project deletions on every run and reports the ones it could not finish", async () => {
  await runRetention("secret", NOW);
  assert.deepEqual(callsOf("deletions"), [["deletions", "secret", NOW]]);
  g.__unfinished = 1;
  await assert.rejects(runRetention("secret", NOW), /1 failed step/);
});
