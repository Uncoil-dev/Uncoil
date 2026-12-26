/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { latestChecks } from "./evaluation";
import { EARLY_FEEDBACK_WAITS_MS, MAX_WAITING_FEEDBACK, WAITING_SHARDS } from "./evaluationEngine";
import { hmacApiKey } from "./http";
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
    await t.run(async (ctx) => ctx.db.patch(projectId, { apiKeyHash: await hmacApiKey(apiKey) }));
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

describe("text in API feedback", () => {
  beforeEach(() => vi.stubEnv("EVALUATION_INTERNAL_SECRET", "s3cret"));
  afterEach(() => vi.unstubAllEnvs());
  const key = `sk-proj-${"Ab1".repeat(12)}`;
  const text = `Ask ann@corp.example, key ${key}`;
  const send = async (settings: Partial<Doc<"projects">>, feedback: { value: string | number | boolean; dataType?: "categorical"; comment?: string }, stored = true) => {
    const { t, projectId } = await setup();
    await t.run((ctx) => ctx.db.patch(projectId, settings));
    if (stored) await seedRun(t, projectId, "run");
    await t.mutation(api.evaluationEngine.recordApiFeedback, { projectId, internalSecret: "s3cret", traceId: "run", kind: "text", reason: feedback.comment, ...feedback, dataType: feedback.dataType ?? (typeof feedback.value === "string" ? "text" : typeof feedback.value === "number" ? "numeric" : "boolean") });
    return t.run(async (ctx) => ({
      feedback: await ctx.db.query("evaluationFeedback").unique(),
      score: await ctx.db.query("scores").unique(),
      waiting: JSON.stringify(await ctx.db.system.query("_scheduled_functions").collect()),
    }));
  };

  test.each<[string, Partial<Doc<"projects">>, string]>([
    ["by default", {}, "Ask [REDACTED_EMAIL], key [REDACTED_API_KEY]"],
    ["only the email rule", { redactionRules: ["email"] }, `Ask [REDACTED_EMAIL], key ${key}`],
    ["only the phone rule, which is not used for comments", { redactionRules: ["phone"] }, text],
    ["hiding off", { redactionEnabled: false }, text],
  ])("follows the hiding settings of the project: %s", async (_name, settings, expected) => {
    const { feedback, score } = await send(settings, { value: text, comment: text });
    expect(feedback).toMatchObject({ value: expected, reason: expected, comment: expected });
    expect(score).toMatchObject({ value: expected, comment: expected });
  });

  test("is hidden before it waits for its run", async () => {
    const { feedback, waiting } = await send({}, { value: text, comment: text }, false);
    expect(feedback).toBeNull();
    expect(waiting).toContain("[REDACTED_EMAIL]");
    expect(waiting).not.toMatch(/ann@corp|sk-proj/);
  });

  test("that already waited is hidden when it is saved", async () => {
    const { t, projectId } = await setup();
    await seedRun(t, projectId, "run");
    await t.mutation(internal.evaluationEngine.saveEarlyFeedback, { feedback: { projectId, traceId: "run", kind: "text", value: text, comment: text }, sentAt: Date.now(), attempt: 0, shard: 0 });
    const hidden = "Ask [REDACTED_EMAIL], key [REDACTED_API_KEY]";
    expect(await t.run((ctx) => ctx.db.query("evaluationFeedback").unique())).toMatchObject({ value: hidden, comment: hidden });
  });

  test.each([
    { value: 4.5, comment: "Wrong total: 1,204.50 instead of 1,240.50 (5 of 9 rows)" },
    { value: false, comment: "Took 45 seconds on 24.12.2026, invoice 20261225-0042 over 1 250 000 NOK" },
    { value: "Helt feil svar \u{1F44E}" },
    { value: "team@corp.example", dataType: "categorical" as const },
  ])("stays as sent when there is nothing to hide, and so does a category (%j)", async (sent) => {
    const { feedback, score } = await send({}, sent);
    expect(feedback).toMatchObject({ value: sent.value, ...(sent.comment ? { reason: sent.comment, comment: sent.comment } : {}) });
    expect(score).toMatchObject({ value: sent.value, dataType: sent.dataType ?? { number: "numeric", boolean: "boolean", string: "text" }[typeof sent.value as string] });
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

test("a suite uses evaluators of its own project, and its test set stays with the people who may open it", async () => {
  const { t, owner, projectId } = await setup();
  const teammate = t.withIdentity({ subject: "teammate", orgId: "org", orgRole: "member" });
  const evaluator = (project: Id<"projects">) => t.run(async (ctx) => {
    const base = { projectId: project, createdBy: "someone", createdAt: 1 };
    const evaluatorId = await ctx.db.insert("evaluators", { ...base, name: "Judge", type: "llm_judge", criteria: "criteria", active: true, updatedAt: 1 });
    await ctx.db.insert("evaluatorVersions", { ...base, evaluatorId, version: 1, config: { target: "trace", scoreType: "boolean", sampleRate: 1, enabledOnline: false } });
    return evaluatorId;
  });
  const own = await evaluator(projectId);
  const foreign = await evaluator(await t.run((ctx) => ctx.db.insert("projects", { name: "Other", clerkOrgId: "other", clerkUserId: "outsider" })));
  const datasetId = await owner.mutation(api.evaluation.createDataset, { projectId, name: "Private", access: "restricted" });
  const datasetItemId = await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId, input: "private row" });
  await expect(owner.mutation(api.evaluationEngine.createSuite, { projectId, name: "Suite", datasetId, evaluatorIds: [own, foreign] })).rejects.toThrow("Evaluator not found");
  await expect(owner.mutation(api.evaluationEngine.createMonitor, { projectId, name: "Monitor", evaluatorId: foreign, scoreName: "ok", aggregation: "average", threshold: 1, windowMinutes: 5, minSamples: 1, severity: "info" })).rejects.toThrow("Evaluator not found");

  const suiteId = await owner.mutation(api.evaluationEngine.createSuite, { projectId, name: "Suite", datasetId, evaluatorIds: [own] });
  await t.run((ctx) => ctx.db.patch(suiteId, { evaluatorIds: [own, foreign] }));
  const jobId = await owner.mutation(api.evaluationEngine.createJob, { projectId, suiteId, mode: "offline", itemCount: 1 });
  const bundle = await owner.query(api.evaluationEngine.getOfflineBundle, { projectId, jobId });
  expect(bundle?.items.map((item) => item.input)).toEqual(["private row"]);
  expect(bundle?.evaluators.map((entry) => entry.evaluator._id)).toEqual([own]);
  await owner.mutation(api.evaluationEngine.recordOfflineResult, { projectId, jobId, evaluatorId: own, evaluatorVersion: 1, datasetItemId, value: false, dataType: "boolean", status: "failed", explanation: "private row is wrong" });

  expect(await teammate.query(api.evaluationEngine.getOfflineBundle, { projectId, jobId })).toBeNull();
  await expect(teammate.mutation(api.evaluationEngine.createJob, { projectId, suiteId, mode: "offline", itemCount: 1 })).rejects.toThrow("suite not found");
  await expect(teammate.mutation(api.evaluationEngine.recordOfflineResult, { projectId, jobId, evaluatorId: own, evaluatorVersion: 1, datasetItemId, value: true, dataType: "boolean", status: "passed" })).rejects.toThrow("reference not found");
  // Nor can they move the run or its release gate, also not with a row of a test set they may open.
  const openSet = await owner.mutation(api.evaluation.createDataset, { projectId, name: "Open" });
  const openItem = await owner.mutation(api.evaluation.addDatasetItem, { projectId, datasetId: openSet, input: "open row" });
  await expect(teammate.mutation(api.evaluationEngine.recordOfflineResult, { projectId, jobId, evaluatorId: own, evaluatorVersion: 1, datasetItemId: openItem, value: true, dataType: "boolean", status: "passed" })).rejects.toThrow("reference not found");
  await expect(teammate.mutation(api.evaluationEngine.setJobStatus, { projectId, jobId, status: "cancelled" })).rejects.toThrow("job not found");
  expect(await owner.query(api.evaluationEngine.suiteGate, { projectId, suiteId, jobId })).toMatchObject({ sampleCount: 1 });
  expect(await teammate.query(api.evaluationEngine.overview, { projectId })).toMatchObject({ recentJobs: [], recentSuites: [] });
  expect((await owner.query(api.evaluationEngine.overview, { projectId }))?.recentJobs.map((job) => job._id)).toEqual([jobId]);
  expect(await teammate.query(api.evaluationEngine.suiteGate, { projectId, suiteId, jobId })).toBeNull();
  for (const [person, count] of [[owner, 1], [teammate, 0]] as const) {
    expect(await person.query(api.evaluationEngine.results, { projectId, jobId })).toHaveLength(count);
    expect((await person.query(api.evaluationEngine.overview, { projectId }))?.recentResults).toHaveLength(count);
    expect(await person.query(api.evaluators.recentResults, { projectId, evaluatorId: own })).toHaveLength(count);
    expect(await person.query(api.evaluation.listScores, { projectId })).toHaveLength(count);
  }
});

test("a long list of scores on large test rows stays within what one query may read", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  for (const access of ["project", "restricted"] as const) {
    const datasetId = await t.run((ctx) => ctx.db.insert("datasets", { projectId, name: access, access, createdBy: "owner", createdAt: 1, updatedAt: 1 }));
    for (let batch = 0; batch < 5; batch++) await t.run(async (ctx) => {
      for (let i = 0; i < 100; i++) {
        const datasetItemId = await ctx.db.insert("datasetItems", { projectId, datasetId, input: "字".repeat(20_000), createdAt: 1 });
        await ctx.db.insert("scores", { projectId, datasetItemId, name: access, value: 1, dataType: "numeric", source: "code", comment: "字".repeat(2_000), createdBy: "system", createdAt: 1 });
      }
    });
  }
  const list = (subject: string) => t.withIdentity({ subject, orgId: "org" }).query(api.evaluation.listScores, { projectId, limit: 1000 });
  expect(await list("owner")).toHaveLength(1000);
  expect((await list("teammate")).filter((score) => score.name === "restricted")).toEqual([]);
});

test("the evaluation overview stays within what one query may read next to long prompts and large rows", async () => {
  const t = convexTest({ schema, modules, transactionLimits: true });
  const projectId = await t.run((ctx) => ctx.db.insert("projects", { name: "Test", clerkOrgId: "org", clerkUserId: "owner" }));
  const by = { projectId, createdBy: "owner", createdAt: 1 };
  const datasetId = await t.run(async (ctx) => {
    await ctx.db.insert("datasets", { ...by, name: "Closed", access: "restricted", updatedAt: 1 });
    return ctx.db.insert("datasets", { ...by, name: "Open", updatedAt: 1 });
  });
  for (let batch = 0; batch < 5; batch++) await t.run(async (ctx) => {
    for (let i = 0; i < 10; i++) await ctx.db.insert("evaluationJobs", { ...by, mode: "offline", status: "completed", prompt: "a".repeat(130_000), itemCount: 0, completedCount: 0, failedCount: 0 });
  });
  const { evaluatorId, jobId } = await t.run(async (ctx) => ({
    evaluatorId: await ctx.db.insert("evaluators", { ...by, name: "Judge", type: "code", criteria: "not_empty", active: true, updatedAt: 1 }),
    jobId: (await ctx.db.query("evaluationJobs").first())!._id,
  }));
  for (let i = 0; i < 20; i++) await t.run(async (ctx) => {
    // A whole number of the int64 kind can be stored too, and JSON has no form for it.
    const datasetItemId = await ctx.db.insert("datasetItems", { projectId, datasetId, input: "a".repeat(700_000), metadata: { n: BigInt(5) }, createdAt: 1 });
    await ctx.db.insert("evaluationResults", { projectId, jobId, evaluatorId, evaluatorVersion: 1, datasetItemId, value: true, dataType: "boolean", status: "passed", createdAt: 1 });
  });
  const overview = await t.withIdentity({ subject: "teammate", orgId: "org" }).query(api.evaluationEngine.overview, { projectId });
  expect(overview?.jobCount).toBe(50);
  expect(overview?.recentResults.length).toBeGreaterThan(0);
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

/** A project with chat channels, a rule that wants "id" in every output, and a monitor on that rule's scores. */
async function monitored(monitor: Partial<Doc<"evaluationMonitors">>) {
  const { t, projectId, owner } = await setup();
  await t.run((ctx) => ctx.db.patch(projectId, {
    slackWebhookUrl: "https://hooks.slack.com/services/T0/B0/x",
    teamsWebhookUrl: "https://example.webhook.office.com/webhookb2/x",
    discordWebhookUrl: "https://discord.com/api/webhooks/1/x",
  }));
  await owner.mutation(api.evaluationEngine.createEvaluator, { projectId, name: "has-id", type: "code", criteria: "contains:id", target: "trace", scoreType: "boolean", rule: "contains:id", sampleRate: 1, enabledOnline: true });
  await owner.mutation(api.evaluationEngine.createMonitor, { projectId, name: "ids missing", scoreName: "has-id", aggregation: "count", threshold: 2, recoveryThreshold: 0, windowMinutes: 15, minSamples: 1, severity: "critical", ...monitor });
  const send = (traceId: string, output: string) => t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "s3cret" }, body: JSON.stringify({ projectId, traceId, spanId: "s1", input: "", output }) });
  // The monitor check is scheduled right after a score is saved.
  const settle = async () => { await vi.advanceTimersByTimeAsync(1); await t.finishInProgressScheduledFunctions(); };
  const grade = async (traceId: string, output: string) => { await send(traceId, output); await settle(); };
  const alerts = () => t.run((ctx) => ctx.db.query("alerts").collect());
  return { t, projectId, grade, settle, alerts };
}

function stubChat(respond: () => Response = () => new Response("ok")) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T12:01:00.000Z"));
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "s3cret");
  const posts: Array<{ host: string; body: string }> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => { posts.push({ host: new URL(url).host, body: String(init.body) }); return respond(); }));
  return posts;
}

const CHAT_HOSTS = ["discord.com", "example.webhook.office.com", "hooks.slack.com"];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("a monitor crossing its line posts once to Slack, Teams and Discord, also when the job is retried", async () => {
  const posts = stubChat();
  const { t, projectId, grade, alerts } = await monitored({});
  await grade("t1", "nothing");
  await grade("t2", "nothing");
  // The whole job runs again, and one more bad score lands in the same window.
  await grade("t2", "nothing");
  await grade("t3", "nothing");
  // A web app from before the server sent these itself still hands the alert back.
  for (const { runId, type, message, triggeredAt } of await alerts()) await t.mutation(api.alerts.createFromServer, { serverSecret: "s3cret", projectId, runId, type, message, triggeredAt });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect((await alerts()).map((alert) => alert.type)).toEqual(["evaluation_monitor"]);
  expect(posts.map((post) => post.host).sort()).toEqual(CHAT_HOSTS);
  for (const post of posts) {
    expect(post.body).toContain("ids missing crossed 2 with 2 samples");
    // There is no run behind a monitor, so the link opens the traces from that hour.
    expect(post.body).toContain(`/dashboard/${projectId}/tracing?from=`);
    expect(post.body).not.toContain("/runs/");
  }
});

test("a chat channel that refuses the message is not tried again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const posts = stubChat(() => new Response("down", { status: 500 }));
  const { t, grade } = await monitored({ threshold: 1 });
  await grade("t1", "nothing");
  await grade("t1", "nothing");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posts.map((post) => post.host).sort()).toEqual(CHAT_HOSTS);
  vi.restoreAllMocks();
});

const at = (time: string) => vi.setSystemTime(new Date(`2026-01-01T${time}:00.000Z`));

test("a monitor posts once when scores cross the line and stays quiet until they recover", async () => {
  const posts = stubChat();
  const { t, grade, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, recoveryThreshold: 0.25 });
  // Three hours of nothing but bad scores.
  for (let i = 0; i < 36; i++) {
    at(`${12 + Math.floor(i / 12)}:${String((i % 12) * 5 + 1).padStart(2, "0")}`);
    await grade(`bad-${i}`, "bad");
  }
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(posts.map((post) => post.host).sort()).toEqual(CHAT_HOSTS);

  // One bad in three is between the lines, so it is still over. One in four is the recovery line.
  at("15:30");
  await grade("b", "bad");
  await grade("g1", "id");
  await grade("g2", "id");
  expect(await alerts()).toHaveLength(1);
  await grade("g3", "id");
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await alerts()).map((alert) => alert.type)).toEqual(["evaluation_monitor", "evaluation_monitor_recovery"]);
  // Neither stays open in the project once scores are back to normal.
  expect((await alerts()).map((alert) => alert.state)).toEqual(["resolved", "resolved"]);
  expect(posts).toHaveLength(6);
  const [slackCrossed, slackRecovered] = posts.filter((post) => post.host === "hooks.slack.com").map((post) => post.body);
  expect(slackCrossed).toContain(":rotating_light:");
  expect(slackRecovered).not.toContain(":rotating_light:");
  expect(slackRecovered).toContain("View traces");
});

test("a new crossing within the cooldown waits, and is sent after it when scores are still bad", async () => {
  stubChat();
  const { grade, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, recoveryThreshold: 0.25 });
  const types = async () => (await alerts()).map((alert) => alert.type);
  at("12:01");
  await grade("a", "bad");
  at("12:17");
  await grade("b", "id");
  expect(await types()).toEqual(["evaluation_monitor", "evaluation_monitor_recovery"]);
  at("12:18");
  await grade("c", "bad");
  // A recovery from a crossing nobody was told about is not news either.
  at("12:19");
  for (const id of ["d", "e", "f"]) await grade(id, "id");
  at("12:29");
  for (const id of ["g", "h", "i", "j"]) await grade(id, "bad");
  expect(await types()).toHaveLength(2);
  at("12:32");
  await grade("k", "bad");
  expect(await types()).toEqual(["evaluation_monitor", "evaluation_monitor_recovery", "evaluation_monitor"]);
});

test("a crossing left open for a day without scores does not silence the next one", async () => {
  stubChat();
  const { grade, alerts } = await monitored({ threshold: 1 });
  await grade("a", "bad");
  vi.setSystemTime(new Date("2026-01-03T12:00:00.000Z"));
  await grade("b", "bad");
  expect((await alerts()).map((alert) => alert.state)).toEqual(["resolved", "active"]);
});

test("an average of a yes/no check is the share that passed, and a broken judge never counts as a recovery", async () => {
  stubChat();
  const { t, projectId, grade, settle, alerts } = await monitored({ aggregation: "average", threshold: 0.7, recoveryThreshold: 0.9 });
  for (const id of ["a", "b", "c"]) await grade(id, "id");
  expect(await alerts()).toEqual([]);

  at("12:20");
  await grade("d", "bad");
  expect((await alerts()).map((alert) => alert.message)).toEqual(["ids missing crossed 0.7 with 1 samples (0.000)."]);
  const { evaluatorId, jobId } = (await t.run((ctx) => ctx.db.query("evaluationResults").first()))!;
  at("12:40");
  for (const [dedupeKey, status] of [["e1", "error"], ["e2", "error"], ["s1", "skipped"]] as const) await t.mutation(internal.evaluationEngine.persistExecutionResult, { projectId, jobId, evaluatorId, evaluatorVersion: 1, traceId: dedupeKey, value: false, dataType: "boolean", status, dedupeKey });
  await settle();
  expect(await alerts()).toHaveLength(1);
  await grade("f", "id");
  expect((await alerts())[1].message).toBe("ids missing recovered at 1.000 with 1 samples.");
});

test("checks skipped for a missing model key do not count as a recovery", async () => {
  stubChat();
  const { t, projectId, grade, settle, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, recoveryThreshold: 0.25 });
  await grade("a", "bad");
  const { evaluatorId, jobId } = (await t.run((ctx) => ctx.db.query("evaluationResults").first()))!;
  for (const dedupeKey of ["s1", "s2", "s3", "s4"]) await t.mutation(internal.evaluationEngine.persistExecutionResult, { projectId, jobId, evaluatorId, evaluatorVersion: 1, traceId: dedupeKey, value: false, dataType: "boolean", status: "skipped", dedupeKey });
  await settle();
  expect((await alerts()).map((alert) => alert.type)).toEqual(["evaluation_monitor"]);
});

test("grades given to runs from before the window do not move a monitor", async () => {
  stubChat();
  const { t, projectId, grade, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, recoveryThreshold: 0.25 });
  const addRun = (runId: string, lastSpanAt: string) => t.run((ctx) => ctx.db.insert("agentRuns", { runId, status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: "2026-01-01T08:00:00.000Z", lastSpanAt, projectId }));
  for (let i = 0; i < 5; i++) {
    await addRun(`old-${i}`, "2026-01-01T09:00:00.000Z");
    await grade(`old-${i}`, "bad");
  }
  expect(await alerts()).toEqual([]);
  // Live scores are measured without them: 0 of 1, then 1 of 2. A long run counts while it is still working.
  await grade("live", "id");
  expect(await alerts()).toEqual([]);
  await addRun("long", "2026-01-01T12:00:30.000Z");
  await grade("long", "bad");
  expect((await alerts()).map((alert) => alert.message)).toEqual(["ids missing crossed 0.5 with 2 samples (0.500)."]);
});

test("a test set whose server went away is marked failed, and one that still records answers is left alone", async () => {
  vi.useFakeTimers();
  try {
    const { t, projectId, owner } = await setup();
    const jobId = await t.run((ctx) => ctx.db.insert("evaluationJobs", { projectId, mode: "offline", status: "queued", itemCount: 3, completedCount: 0, failedCount: 0, createdBy: "owner", createdAt: Date.now() }));
    const job = () => t.run((ctx) => ctx.db.get(jobId));
    const wait = async () => { await vi.advanceTimersByTimeAsync(15 * 60_000 + 1000); await t.finishInProgressScheduledFunctions(); };
    await owner.mutation(api.evaluationEngine.setJobStatus, { projectId, jobId, status: "running" });
    await t.run((ctx) => ctx.db.patch(jobId, { completedCount: 1 }));
    await wait();
    expect((await job())?.status).toBe("running");
    await wait();
    expect(await job()).toMatchObject({ status: "failed", error: expect.stringContaining("Start the test set again"), completedAt: expect.any(Number) });
  } finally {
    vi.useRealTimers();
  }
});

test("answers to a test set do not move a monitor, and a big set does not push live scores out", async () => {
  stubChat();
  const { t, projectId, grade, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, recoveryThreshold: 0.25 });
  await grade("good", "id");
  await t.run(async (ctx) => {
    const evaluatorId = (await ctx.db.query("evaluators").first())!._id;
    const jobId = await ctx.db.insert("evaluationJobs", { projectId, mode: "offline", status: "running", itemCount: 501, completedCount: 0, failedCount: 0, createdBy: "owner", createdAt: Date.now() });
    const datasetId = await ctx.db.insert("datasets", { projectId, name: "set", createdBy: "owner", createdAt: Date.now(), updatedAt: Date.now() });
    const datasetItemId = await ctx.db.insert("datasetItems", { projectId, datasetId, input: "q", createdAt: Date.now() });
    for (let i = 0; i < 501; i++) await ctx.db.insert("evaluationResults", { projectId, jobId, evaluatorId, evaluatorVersion: 1, datasetItemId, value: false, dataType: "boolean", status: "failed", createdAt: Date.now() });
  });
  await grade("good-2", "id");
  expect(await alerts()).toEqual([]);
  await grade("bad", "bad");
  await grade("bad-2", "bad");
  expect((await alerts()).map((alert) => alert.message)).toEqual(["ids missing crossed 0.5 with 4 samples (0.500)."]);
});

test("a grouped monitor measures each group apart, and tells and closes them apart", async () => {
  stubChat();
  const { t, projectId, settle, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, recoveryThreshold: 0.25, groupBy: "environment" });
  const grade = async (traceId: string, output: string, environment?: string) => {
    await t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "s3cret" }, body: JSON.stringify({ projectId, traceId, spanId: "s1", input: "", output, environment }) });
    await settle();
  };
  for (const id of ["p1", "p2", "p3", "p4"]) await grade(id, "id", "production");
  // Two bad of six is under the line for all scores together, and over it for staging.
  await grade("s1", "bad", "staging");
  await grade("s2", "bad", "staging");
  expect((await alerts()).map((alert) => alert.message)).toEqual(["ids missing crossed 0.5 for environment staging with 1 samples (1.000)."]);
  // A score sent without one, whose run is stored with it, joins its run's environment. Good scores there do not close staging's alert.
  await t.run((ctx) => ctx.db.insert("agentRuns", { runId: "p5", status: "completed", spanCount: 1, totalCostUsd: 0, startedAt: new Date().toISOString(), environment: "production", projectId }));
  await grade("p5", "id");
  await grade("none", "id");
  expect((await alerts()).map((alert) => alert.state)).toEqual(["active"]);
  expect(await t.run(async (ctx) => (await ctx.db.query("evaluationMonitorState").collect()).map((state) => [state.group ?? null, state.sampleCount, state.breached]))).toEqual([["production", 5, false], ["staging", 2, true], [null, 1, false]]);
  for (const id of ["s3", "s4", "s5", "s6", "s7", "s8"]) await grade(id, "id", "staging");
  expect((await alerts()).map((alert) => alert.state)).toEqual(["resolved", "resolved"]);
  expect((await alerts())[1].message).toBe("ids missing recovered at 0.250 for environment staging with 8 samples.");
});

test("an alert whose group gets no scores anymore is closed", async () => {
  stubChat();
  const { t, projectId, grade, settle, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5 });
  const gradeIn = async (traceId: string, output: string, environment: string) => {
    await t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "s3cret" }, body: JSON.stringify({ projectId, traceId, spanId: "s1", input: "", output, environment }) });
    await settle();
  };
  const states = async () => (await alerts()).map((alert) => alert.state);
  // Crossed while all scores were still measured together.
  await grade("old", "bad");
  await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("evaluationMonitors").first())!._id, { groupBy: "environment" }));
  vi.advanceTimersByTime(16 * 60_000);
  await gradeIn("s1", "bad", "staging");
  expect(await states()).toEqual(["active", "active"]);
  // A quiet hour says nothing about either. After a day without scores both alerts are closed, without a recovery message.
  vi.advanceTimersByTime(60 * 60_000);
  await gradeIn("p1", "id", "production");
  expect(await states()).toEqual(["active", "active"]);
  vi.advanceTimersByTime(24 * 60 * 60_000);
  await gradeIn("p2", "id", "production");
  expect(await states()).toEqual(["resolved", "resolved"]);
});

test("a monitor can group by model, tag or prompt version", async () => {
  stubChat();
  for (const [groupBy, expected] of [["model", ["model m1"]], ["tag", ["tag a", "tag b"]], ["prompt_version", ["prompt greeting v2"]]] as const) {
    const { t, projectId, settle, alerts } = await monitored({ aggregation: "failure_rate", threshold: 0.5, groupBy });
    await t.run(async (ctx) => {
      const now = Date.now();
      const promptId = await ctx.db.insert("prompts", { projectId, name: "greeting", type: "text", createdBy: "owner", createdAt: now, updatedAt: now });
      const promptVersionId = await ctx.db.insert("promptVersions", { promptId, projectId, version: 2, content: "hi", variables: [], labels: [], createdBy: "owner", createdAt: now });
      await ctx.db.insert("promptTraceLinks", { projectId, promptId, promptVersionId, traceId: "t1", createdAt: now });
    });
    await t.fetch("/evaluation/online", { method: "POST", headers: { "content-type": "application/json", "x-uncoil-evaluation-secret": "s3cret" }, body: JSON.stringify({ projectId, traceId: "t1", spanId: "s1", input: "", output: "bad", modelId: "m1", tags: ["a", "b", "a"] }) });
    await settle();
    expect((await alerts()).map((alert) => alert.message).sort()).toEqual(expected.map((name) => `ids missing crossed 0.5 for ${name} with 1 samples (1.000).`));
  }
});

test("a score exactly on the line, or an average with a low recovery line, still alerts", async () => {
  stubChat();
  const onTheLine = await monitored({ aggregation: "failure_rate", threshold: 1, recoveryThreshold: undefined });
  await onTheLine.grade("t1", "bad");
  expect((await onTheLine.alerts()).map((alert) => alert.type)).toEqual(["evaluation_monitor"]);
  // The form keeps recovery at 0.03 when "Numeric average" is picked.
  const average = await monitored({ aggregation: "average", threshold: 0.7, recoveryThreshold: 0.03 });
  const { evaluatorId, jobId } = await average.t.run(async (ctx) => ({
    evaluatorId: (await ctx.db.query("evaluators").first())!._id,
    jobId: await ctx.db.insert("evaluationJobs", { projectId: average.projectId, mode: "online", status: "running", itemCount: 0, completedCount: 0, failedCount: 0, createdBy: "system", createdAt: Date.now() }),
  }));
  await average.t.mutation(internal.evaluationEngine.persistExecutionResult, { projectId: average.projectId, jobId, evaluatorId, evaluatorVersion: 1, traceId: "t1", value: 0.4, dataType: "numeric", status: "failed", dedupeKey: "t1" });
  await average.settle();
  expect((await average.alerts()).map((alert) => alert.type)).toEqual(["evaluation_monitor"]);
});
