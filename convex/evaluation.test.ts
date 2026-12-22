/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { latestChecks } from "./evaluation";
import { EARLY_FEEDBACK_WAITS_MS, MAX_WAITING_FEEDBACK, WAITING_SHARDS } from "./evaluationEngine";
import schema from "./schema";
import { FEEDBACK_DROPPED_SHOWN_MS } from "./setupHealth";

const modules = import.meta.glob("./**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash", apiKeyStatus: "active" }));
  return { t, projectId, owner: t.withIdentity({ subject: "owner", orgId: "org" }), outsider: t.withIdentity({ subject: "outsider", orgId: "other" }) };
}

async function seedRun(t: Awaited<ReturnType<typeof setup>>["t"], projectId: Id<"projects">, runId: string) {
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "2026-01-01T00:00:00Z", projectId }));
}

test("scores must match their type and name a trace or span", async () => {
  const { owner, projectId } = await setup();
  const base = { projectId, traceId: "t1", name: "helpfulness", source: "user" as const };
  await owner.mutation(api.evaluation.createScore, { ...base, value: 0.8, dataType: "numeric" });
  await owner.mutation(api.evaluation.createScore, { ...base, name: "ok", value: true, dataType: "boolean" });
  await owner.mutation(api.evaluation.createScore, { ...base, name: "tone", value: "friendly", dataType: "categorical" });
  await expect(owner.mutation(api.evaluation.createScore, { ...base, value: "high", dataType: "numeric" })).rejects.toThrow("needs a number");
  await expect(owner.mutation(api.evaluation.createScore, { ...base, value: 1, dataType: "boolean" })).rejects.toThrow("true or false");
  await expect(owner.mutation(api.evaluation.createScore, { ...base, value: " ", dataType: "categorical" })).rejects.toThrow("value of up to");
  await expect(owner.mutation(api.evaluation.createScore, { ...base, traceId: " ", value: 1, dataType: "numeric" })).rejects.toThrow("trace or span");
  await expect(owner.mutation(api.evaluation.createScore, { ...base, name: "x".repeat(101), value: 1, dataType: "numeric" })).rejects.toThrow("100 characters");
});

test("listScores honours the limit, newest first, and hides other projects", async () => {
  const { owner, outsider, projectId } = await setup();
  for (let i = 0; i < 5; i++) await owner.mutation(api.evaluation.createScore, { projectId, traceId: `t${i}`, name: "n", value: i, dataType: "numeric", source: "user" });
  const two = await owner.query(api.evaluation.listScores, { projectId, limit: 2 });
  expect(two.map((score) => score.value)).toEqual([4, 3]);
  expect(await owner.query(api.evaluation.listScores, { projectId })).toHaveLength(5);
  expect(await outsider.query(api.evaluation.listScores, { projectId })).toEqual([]);
});

test("evaluator overview reports config and recent results", async () => {
  const { t, owner, outsider, projectId } = await setup();
  const evaluatorId = await owner.mutation(api.evaluationEngine.createEvaluator, { projectId, name: "has-id", type: "code", criteria: "contains:id", target: "trace", scoreType: "boolean", rule: "contains:id", sampleRate: 1, enabledOnline: true });
  const jobId = await t.run((ctx) => ctx.db.insert("evaluationJobs", { projectId, mode: "online", status: "completed", itemCount: 2, completedCount: 2, failedCount: 1, createdBy: "system", createdAt: Date.now() }));
  for (const [i, status] of (["passed", "failed"] as const).entries()) {
    await t.run((ctx) => ctx.db.insert("evaluationResults", { projectId, jobId, evaluatorId, evaluatorVersion: 1, traceId: `t${i}`, value: status === "passed" ? 1 : 0, dataType: "numeric", status, createdAt: Date.now() + i }));
  }
  const [row] = await owner.query(api.evaluators.overview, { projectId });
  expect(row!.config).toMatchObject({ version: 1, scoreType: "boolean", sampleRate: 1, enabledOnline: true });
  expect(row!.stats).toMatchObject({ runs: 2, passed: 1, failed: 1, errored: 0, passRate: 0.5, average: 0.5 });
  expect((await owner.query(api.evaluators.recentResults, { projectId, evaluatorId })).map((result) => result.status)).toEqual(["failed", "passed"]);
  expect(await outsider.query(api.evaluators.overview, { projectId })).toEqual([]);
  expect(await outsider.query(api.evaluators.recentResults, { projectId, evaluatorId })).toEqual([]);
});

test("editing an evaluator writes a new version and keeps its kind", async () => {
  const { owner, outsider, projectId } = await setup();
  const evaluatorId = await owner.mutation(api.evaluationEngine.createEvaluator, { projectId, name: "one", type: "code", criteria: "not_empty", target: "trace", scoreType: "boolean", rule: "not_empty", sampleRate: 0, enabledOnline: false });
  await owner.mutation(api.evaluationEngine.createEvaluator, { projectId, name: "two", type: "code", criteria: "json_valid", target: "trace", scoreType: "boolean", rule: "json_valid", sampleRate: 0, enabledOnline: false });
  const base = { projectId, evaluatorId, name: "one-renamed", criteria: "contains:ok", scoreType: "numeric" as const, sampleRate: 0.5, enabledOnline: true };
  expect(await owner.mutation(api.evaluators.update, base)).toBe(2);
  const [first] = (await owner.query(api.evaluators.overview, { projectId })).filter((row) => row.evaluator._id === evaluatorId);
  expect(first!.evaluator).toMatchObject({ name: "one-renamed", criteria: "contains:ok", type: "code" });
  expect(first!.config).toMatchObject({ version: 2, scoreType: "boolean", rule: "contains:ok", sampleRate: 0.5, enabledOnline: true });
  await expect(owner.mutation(api.evaluators.update, { ...base, name: "two" })).rejects.toThrow("already exists");
  await expect(owner.mutation(api.evaluators.update, { ...base, sampleRate: 2 })).rejects.toThrow("between 0 and 1");
  await expect(owner.mutation(api.evaluators.update, { ...base, criteria: " " })).rejects.toThrow("required");
  await expect(outsider.mutation(api.evaluators.update, base)).rejects.toThrow("access denied");
});

test("promoting a trace twice reuses the dataset item and keeps other traces separate", async () => {
  const { t, owner, projectId } = await setup();
  const datasetId = await owner.mutation(api.evaluation.createDataset, { projectId, name: "golden" });
  const first = await owner.mutation(api.evaluation.promoteTraceToDataset, { projectId, datasetId, traceId: " t1 ", input: "hello" });
  expect(await owner.mutation(api.evaluation.promoteTraceToDataset, { projectId, datasetId, traceId: "t1", input: "hello again" })).toEqual(first);
  const other = await owner.mutation(api.evaluation.promoteTraceToDataset, { projectId, datasetId, traceId: "t2", input: "bye" });
  expect(other).not.toEqual(first);
  const items = await t.run((ctx) => ctx.db.query("datasetItems").collect());
  expect(items.map((item) => item.traceId).sort()).toEqual(["t1", "t2"]);
});

test("feedback dedupe keys only match within the same project", async () => {
  const { t, owner, projectId } = await setup();
  const otherProjectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash2", apiKeyStatus: "active" }));
  const feedback = { traceId: "t1", kind: "thumb" as const, value: true, dedupeKey: "shared-key" };
  for (const id of [projectId, otherProjectId]) await seedRun(t, id, "t1");
  const first = await owner.mutation(api.evaluationEngine.recordFeedback, { projectId, ...feedback });
  expect(await owner.mutation(api.evaluationEngine.recordFeedback, { projectId, ...feedback })).toEqual(first);
  const other = await owner.mutation(api.evaluationEngine.recordFeedback, { projectId: otherProjectId, ...feedback });
  expect(other).not.toEqual(first);
  expect(await owner.query(api.evaluation.listScores, { projectId: otherProjectId })).toHaveLength(1);
});

test("feedback dedupe keys that differ only by whitespace are one submission", async () => {
  const { t, owner, projectId } = await setup();
  await seedRun(t, projectId, "t1");
  const feedback = { projectId, traceId: "t1", kind: "thumb" as const, value: true };
  const first = await owner.mutation(api.evaluationEngine.recordFeedback, { ...feedback, dedupeKey: "retry-key" });
  expect(await owner.mutation(api.evaluationEngine.recordFeedback, { ...feedback, dedupeKey: "  retry-key\n" })).toEqual(first);
  expect(await owner.query(api.evaluation.listScores, { projectId })).toHaveLength(1);
});

test("feedback only attaches to a run that exists in the same project", async () => {
  const { t, owner, projectId } = await setup();
  const otherProjectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org", clerkUserId: "owner", apiKeyHash: "hash2", apiKeyStatus: "active" }));
  await seedRun(t, otherProjectId, "foreign-run");
  const feedback = { projectId, kind: "thumb" as const, value: true };
  await expect(owner.mutation(api.evaluationEngine.recordFeedback, { ...feedback, traceId: "missing-run" })).rejects.toThrow("Run not found");
  await expect(owner.mutation(api.evaluationEngine.recordFeedback, { ...feedback, traceId: "foreign-run" })).rejects.toThrow("Run not found");
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "s3cret");
  const apiArgs = { ...feedback, internalSecret: "s3cret" };
  await seedRun(t, projectId, "real-run");
  await owner.mutation(api.evaluationEngine.recordFeedback, { ...feedback, traceId: "real-run" });
  await t.mutation(api.evaluationEngine.recordApiFeedback, { ...apiArgs, traceId: "real-run" });
  expect(await owner.query(api.evaluation.listScores, { projectId })).toHaveLength(2);
  vi.unstubAllEnvs();
});

describe("API feedback sent before its run is stored", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("EVALUATION_INTERNAL_SECRET", "s3cret");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  const score = (projectId: Id<"projects">, traceId: string, value: boolean) => ({ projectId, internalSecret: "s3cret", traceId, kind: "text" as const, dataType: "boolean" as const, scoreName: "policy", value, dedupeKey: `${traceId}-${value}` });
  const wait = async (t: Awaited<ReturnType<typeof setup>>["t"], ms: number) => {
    await vi.advanceTimersByTimeAsync(ms + 10);
    await t.finishInProgressScheduledFunctions();
  };

  test("is attached once the run arrives and keeps the time it was sent", async () => {
    const { t, owner, projectId } = await setup();
    const sentAt = Date.now();
    expect(await t.mutation(api.evaluationEngine.recordApiFeedback, score(projectId, "run", false))).toBeNull();
    expect(await owner.query(api.evaluation.listScores, { projectId })).toEqual([]);
    await wait(t, EARLY_FEEDBACK_WAITS_MS[0]!);
    await seedRun(t, projectId, "run");
    // A newer result is saved straight away and stays the newest when the waiting one lands after it.
    await t.mutation(api.evaluationEngine.recordApiFeedback, score(projectId, "run", true));
    await wait(t, EARLY_FEEDBACK_WAITS_MS[1]!);
    const scores = await owner.query(api.evaluation.listScores, { projectId });
    expect(scores.map((row) => row.value)).toEqual([false, true]);
    expect(scores[0]!.createdAt).toBe(sentAt);
    expect((await owner.query(api.evaluation.traceFeedback, { projectId, traceIds: ["run"] })).passedChecks).toEqual({ run: ["policy"] });
  });

  test("never attaches to another project's run and is dropped after a day", async () => {
    const { t, owner, projectId } = await setup();
    const other = await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "org", clerkUserId: "owner" }));
    await seedRun(t, other, "foreign-run");
    expect(await t.mutation(api.evaluationEngine.recordApiFeedback, score(projectId, "foreign-run", true))).toBeNull();
    for (const ms of EARLY_FEEDBACK_WAITS_MS) await wait(t, ms);
    expect(await t.run((ctx) => ctx.db.query("scores").collect())).toEqual([]);
    const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(jobs).toHaveLength(EARLY_FEEDBACK_WAITS_MS.length);
    expect(jobs.every((job) => job.state.kind === "success")).toBe(true);
    expect(await owner.query(api.evaluation.listScores, { projectId })).toEqual([]);
  });

  test("tells the project which run id never arrived, in one notice that stays up for a week", async () => {
    const { t, owner, projectId } = await setup();
    const notices = () => owner.query(api.setupHealth.listOpen, { projectId });
    const sync = () => t.mutation(internal.setupHealth.syncPage, { cursor: null, now: Date.now() });
    for (const traceId of ["typo-1", "typo-2"]) {
      await t.mutation(api.evaluationEngine.recordApiFeedback, score(projectId, traceId, true));
      expect((await notices()).some((notice) => notice.message.includes(traceId))).toBe(false);
      for (const ms of EARLY_FEEDBACK_WAITS_MS) await wait(t, ms);
      await sync();
      expect(await notices()).toMatchObject([{ kind: "feedback_dropped", message: expect.stringContaining(`"${traceId}"`) }]);
    }
    await wait(t, FEEDBACK_DROPPED_SHOWN_MS);
    await sync();
    expect(await notices()).toEqual([]);
  });

  test("is refused when too much already waits, on both addresses, until places are free again", async () => {
    const { t, projectId } = await setup();
    vi.stubEnv("UNCOIL_API_KEY_HASH_SECRET", "hash");
    await t.run(async (ctx) => {
      for (let shard = 0; shard < WAITING_SHARDS; shard++) await ctx.db.insert("waitingFeedback", { projectId, shard, count: MAX_WAITING_FEEDBACK / WAITING_SHARDS - (shard === 7 ? 1 : 0) });
    });
    const send = (traceId: string) => t.mutation(api.evaluationEngine.recordApiFeedback, score(projectId, traceId, true));
    expect(await send("last-place")).toBeNull();
    await expect(send("one-too-many")).rejects.toThrow("1,000 other scores");
    const apiKey = "uncoil_sk_live_eu_test";
    // What the server computes for this key with the secret "hash".
    await t.run((ctx) => ctx.db.patch(projectId, { apiKeyHash: "d9a0c8e5d4706b69e55b5e6edf884c80f09cf1fcf3887a4ead57d83b86bb89b1" }));
    const viaHttp = await t.fetch("/evaluation/feedback", { method: "POST", body: JSON.stringify({ apiKey, projectId, traceId: "one-too-many", kind: "star", value: 4 }) });
    expect(viaHttp.status).toBe(429);
    expect((await viaHttp.json()).error).toContain("1,000 other scores");
    // Feedback for a stored run needs no place, and a saved item gives its place back.
    await seedRun(t, projectId, "last-place");
    expect(await send("last-place")).not.toBeNull();
    await wait(t, EARLY_FEEDBACK_WAITS_MS[0]!);
    expect(await send("next")).toBeNull();
  });

  test("is refused when an id or comment is too long", async () => {
    const { t, projectId } = await setup();
    const send = (extra: object) => t.mutation(api.evaluationEngine.recordApiFeedback, { ...score(projectId, "run", true), ...extra });
    await expect(send({ traceId: "x".repeat(201) })).rejects.toThrow("traceId can have at most 200 characters");
    await expect(send({ comment: "x".repeat(10_001) })).rejects.toThrow("comment can have at most 10,000 characters");
  });

  test("is refused at once when the value does not fit its type", async () => {
    const { t, projectId } = await setup();
    await expect(t.mutation(api.evaluationEngine.recordApiFeedback, { ...score(projectId, "run", true), dataType: "numeric" })).rejects.toThrow("does not match");
  });
});

test("dashboard feedback rejects values that do not fit the feedback kind", async () => {
  const { t, owner, projectId } = await setup();
  await seedRun(t, projectId, "t1");
  const base = { projectId, traceId: "t1" };
  await expect(owner.mutation(api.evaluationEngine.recordFeedback, { ...base, kind: "thumb", value: "up" })).rejects.toThrow("does not match");
  await expect(owner.mutation(api.evaluationEngine.recordFeedback, { ...base, kind: "star", value: Number.NaN })).rejects.toThrow("does not match");
  await expect(owner.mutation(api.evaluationEngine.recordFeedback, { ...base, kind: "text", value: "  " })).rejects.toThrow("does not match");
  expect(await owner.query(api.evaluation.listScores, { projectId })).toEqual([]);
  await owner.mutation(api.evaluationEngine.recordFeedback, { ...base, kind: "star", value: 4 });
  expect(await owner.query(api.evaluation.listScores, { projectId })).toHaveLength(1);
});

test("evaluation results can be narrowed by trace or job without leaking another project's rows", async () => {
  const { t, owner, projectId } = await setup();
  const evaluatorId = await owner.mutation(api.evaluationEngine.createEvaluator, { projectId, name: "one", type: "code", criteria: "not_empty", target: "trace", scoreType: "boolean", rule: "not_empty", sampleRate: 0, enabledOnline: false });
  const seeded = await t.run(async (ctx) => {
    const otherProject = await ctx.db.insert("projects", { name: "Other", clerkOrgId: "org2", clerkUserId: "other" });
    const job = (pid: Id<"projects">) => ctx.db.insert("evaluationJobs", { projectId: pid, mode: "offline", status: "completed", itemCount: 1, completedCount: 1, failedCount: 0, createdBy: "owner", createdAt: 1 });
    const [jobA, jobB, otherJob] = [await job(projectId), await job(projectId), await job(otherProject)];
    const row = (pid: Id<"projects">, jobId: Id<"evaluationJobs">, traceId: string) =>
      ctx.db.insert("evaluationResults", { projectId: pid, jobId, evaluatorId, evaluatorVersion: 1, traceId, value: true, dataType: "boolean", status: "passed", createdAt: 1 });
    await row(projectId, jobA, "t1");
    await row(projectId, jobB, "t2");
    await row(otherProject, otherJob, "t1");
    return { jobA };
  });
  expect(await owner.query(api.evaluationEngine.results, { projectId })).toHaveLength(2);
  const byTrace = await owner.query(api.evaluationEngine.results, { projectId, traceId: "t1" });
  expect(byTrace.map((r) => r.traceId)).toEqual(["t1"]);
  const byJob = await owner.query(api.evaluationEngine.results, { projectId, jobId: seeded.jobA });
  expect(byJob.map((r) => r.traceId)).toEqual(["t1"]);
});

test("viewers and annotators cannot change datasets or evaluation setup; annotators may queue and score", async () => {
  const { t, projectId } = await setup();
  for (const orgRole of ["annotator", "org:viewer"]) {
    const reader = t.withIdentity({ subject: orgRole, orgId: "org", orgRole });
    await expect(reader.mutation(api.evaluation.createDataset, { projectId, name: "d" })).rejects.toThrow("Developer access required");
    await expect(reader.mutation(api.evaluationEngine.createMonitor, { projectId, name: "m", scoreName: "s", aggregation: "count", threshold: 1, windowMinutes: 5, minSamples: 1, severity: "info" })).rejects.toThrow("Developer access required");
  }
  expect(await t.run((ctx) => ctx.db.query("datasets").collect())).toHaveLength(0);
  expect(await t.run((ctx) => ctx.db.query("evaluationMonitors").collect())).toHaveLength(0);
  const annotator = t.withIdentity({ subject: "annotator", orgId: "org", orgRole: "annotator" });
  await annotator.mutation(api.evaluationEngine.queueTraceForReview, { projectId, traceId: "t1" });
  await expect(t.withIdentity({ subject: "v", orgId: "org", orgRole: "org:viewer" }).mutation(api.evaluationEngine.queueTraceForReview, { projectId, traceId: "t2" })).rejects.toThrow("Annotator access required");
  await t.withIdentity({ subject: "dev", orgId: "org", orgRole: "member" }).mutation(api.evaluation.createDataset, { projectId, name: "d" });
  expect(await t.run((ctx) => ctx.db.query("datasets").collect())).toHaveLength(1);
  expect(await t.run((ctx) => ctx.db.query("annotations").collect())).toHaveLength(1);
});

test("thumbs sent through the feedback API show in the runs column and session counts", async () => {
  const { t, owner, projectId } = await setup();
  await seedRun(t, projectId, "bad-run");
  await seedRun(t, projectId, "good-run");
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "s3cret");
  const send = (traceId: string, value: boolean) => t.mutation(api.evaluationEngine.recordApiFeedback, { projectId, internalSecret: "s3cret", traceId, kind: "thumb", value, endUserId: "maria.l", comment: "no help" });
  await send("bad-run", false);
  await send("good-run", true);
  const traceIds = ["bad-run", "good-run"];
  expect(await owner.query(api.evaluation.myFeedback, { projectId, traceIds })).toEqual({ "bad-run": false, "good-run": true });
  expect(await owner.query(api.evaluation.feedbackCounts, { projectId, traceIds })).toEqual({ "bad-run": { up: 0, down: 1 }, "good-run": { up: 1, down: 0 } });
  await owner.mutation(api.evaluation.setFeedback, { projectId, traceId: "bad-run", value: true });
  expect((await owner.query(api.evaluation.myFeedback, { projectId, traceIds }))["bad-run"]).toBe(true);
  vi.unstubAllEnvs();
});

test("API boolean checks flag completed runs without becoming thumbs", async () => {
  const { t, owner, outsider, projectId } = await setup();
  await seedRun(t, projectId, "run");
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "test-key");
  try {
    const args = { projectId, traceIds: ["run"] };
    const send = (value: boolean) => t.mutation(api.evaluationEngine.recordApiFeedback, {
      projectId, traceId: "run", internalSecret: "test-key", kind: "text", dataType: "boolean", scoreName: "policy", value,
    });
    await send(false);
    expect(await owner.query(api.evaluation.traceFeedback, args)).toEqual({ ratings: {}, failedChecks: { run: "policy" }, passedChecks: {}, allFailedChecks: { run: ["policy"] }, checksIncomplete: {} });
    expect(await outsider.query(api.evaluation.traceFeedback, args)).toEqual({ ratings: {}, failedChecks: {}, passedChecks: {}, allFailedChecks: {}, checksIncomplete: {} });
    expect(await owner.query(api.evaluation.feedbackCounts, args)).toEqual({ run: { up: 0, down: 0 } });
    await send(true);
    // A passing result is recorded evidence too, unlike a run no check has scored.
    expect(await owner.query(api.evaluation.traceFeedback, { projectId, traceIds: ["run", "unscored"] })).toEqual({ ratings: {}, failedChecks: {}, passedChecks: { run: ["policy"] }, allFailedChecks: {}, checksIncomplete: {} });
  } finally {
    vi.unstubAllEnvs();
  }
});

async function seedChecks(t: Awaited<ReturnType<typeof setup>>["t"], projectId: Id<"projects">, traceId: string, results: [string, boolean][], startAt = 1000) {
  await t.run(async (ctx) => {
    for (const [i, [name, value]] of results.entries()) {
      await ctx.db.insert("scores", { projectId, traceId, name, value, dataType: "boolean", source: "user", createdBy: "owner", createdAt: startAt + i });
    }
  });
}

test("every failed check is listed newest first, while the single failed check stays the newest", async () => {
  const { t, owner, outsider, projectId } = await setup();
  await seedChecks(t, projectId, "s04", [["format", true], ["tone", false], ["accuracy", false]]);
  const args = { projectId, traceIds: ["s04"] };
  const result = await owner.query(api.evaluation.traceFeedback, args);
  expect(result.allFailedChecks).toEqual({ s04: ["accuracy", "tone"] });
  expect(result.failedChecks).toEqual({ s04: "accuracy" });
  expect(result.passedChecks).toEqual({ s04: ["format"] });
  expect(result.checksIncomplete).toEqual({});
  expect((await outsider.query(api.evaluation.traceFeedback, args)).allFailedChecks).toEqual({});
});

test("repeated results use the newest, and a check that failed then passed counts as passed", async () => {
  const { t, owner, projectId } = await setup();
  await seedChecks(t, projectId, "run", [["tone", false], ["accuracy", true], ["tone", true], ["accuracy", false], ["format", false], ["format", false]]);
  const result = await owner.query(api.evaluation.traceFeedback, { projectId, traceIds: ["run"] });
  expect(result.allFailedChecks).toEqual({ run: ["format", "accuracy"] });
  expect(result.passedChecks).toEqual({ run: ["tone"] });
});

test("a run with more scores than the read limit is marked incomplete, one with exactly the limit is not", async () => {
  const { t, owner, projectId } = await setup();
  const names = (count: number): [string, boolean][] => Array.from({ length: count }, (_, i) => [`check_${i}`, i !== 0]);
  await seedChecks(t, projectId, "over", names(51));
  await seedChecks(t, projectId, "exact", names(50));
  await seedChecks(t, projectId, "short", names(49));
  const result = await owner.query(api.evaluation.traceFeedback, { projectId, traceIds: ["over", "exact", "short"] });
  expect(result.checksIncomplete).toEqual({ over: true });
  // The oldest of 51 results (check_0, the only failure) is not read.
  expect(result.passedChecks.over).toHaveLength(50);
  expect(result.allFailedChecks).toEqual({ exact: ["check_0"], short: ["check_0"] });
  expect(result.passedChecks.exact).toHaveLength(49);
});

test("latestChecks ignores span scores, thumbs and non boolean scores", () => {
  const score = (extra: Record<string, unknown>) => ({ name: "n", dataType: "boolean", value: false, source: "api", createdAt: 1, ...extra }) as unknown as Doc<"scores">;
  const result = latestChecks([score({ name: "a", spanId: "s1" }), score({ name: "feedback" }), score({ name: "num", dataType: "numeric", value: 0 }), score({ name: "b" })]);
  expect(result).toEqual({ failed: ["b"], passed: [], incomplete: false });
});
