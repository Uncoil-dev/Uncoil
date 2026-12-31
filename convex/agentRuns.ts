import { countSpans } from "./monthlySpans";
import { indexOfSpanId, rememberSpanId } from "./spanIds";
import { roleCanChange } from "./memberRoles";
import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./functions";
import { paginationOptsValidator } from "convex/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireServer } from "./serverAuth";
import { keyAllows } from "./apiKeyAccess";
import { projectForKeyHash } from "./projectApiKeys";
import { MAX_RUNS_SCANNED } from "./budgets";
import { isSetupCheckRun } from "../src/lib/onboarding-runs";
import { effectiveRetentionDays, isWithinRetention } from "../src/lib/retention";
import { RUN_TREND_LIMIT, bucketRunsByDay, p95DurationMs } from "../src/lib/run-trend";
import { projectPlanTier } from "../src/lib/past-due-grace";
import { countForAlerts, failedStepTotal } from "./alertStats";
import { touchProjectActivity } from "./projectActivity";
import { recordAlert } from "./alerts";
import { isInternalProject } from "../src/lib/internal-test";

const MAX_COUNTABLE_RUNS = 1000;

function canAccessProject(
  project: { clerkOrgId?: string; clerkUserId?: string },
  identity: { subject: string; tokenIdentifier: string },
) {
  const orgId = (identity as { orgId?: unknown; org_id?: unknown }).orgId ??
    (identity as { org_id?: unknown }).org_id;
  if (typeof orgId === "string" && project.clerkOrgId === orgId) return true;
  return typeof project.clerkUserId === "string" && project.clerkUserId === identity.subject;
}

/**
 * How long a failed run waits before "a run fails" automations hear about it. A retry in the same run
 * often succeeds within seconds, so the run is checked again after this delay and only announced if it
 * is still failed.
 */
export const FAILURE_ANNOUNCE_DELAY_MS = 90_000;

/**
 * Schedules the failure check, so ingestion never waits on someone else's server. Returns the check's
 * number, which the caller stores on the run as `failureCheck`.
 *
 * Re-fail rule: every time a run turns failed it gets a new check, so a run that recovered and later
 * fails again is announced again, once. Only the newest check may announce, so a fail, recover, fail
 * inside the grace period sends one announcement for the final failure, not one per failure.
 */
async function scheduleFailureCheck(ctx: MutationCtx, runDocId: Id<"agentRuns">, previousCheck: number | undefined) {
  const check = (previousCheck ?? 0) + 1;
  await ctx.scheduler.runAfter(FAILURE_ANNOUNCE_DELAY_MS, internal.agentRuns.announceFailureIfStillFailed, { runDocId, check });
  return check;
}

/** Tells any "a run fails" automation, unless a retry has completed the run or a newer check replaced this one. */
export const announceFailureIfStillFailed = internalMutation({
  args: { runDocId: v.id("agentRuns"), check: v.optional(v.number()) },
  handler: async (ctx, { runDocId, check }) => {
    const run = await ctx.db.get(runDocId);
    if (!run || run.status !== "failed") return false;
    if (check !== undefined && run.failureCheck !== check) return false;
    const { projectId, runId, environment } = run;
    if (isInternalProject(await ctx.db.get(projectId))) return false;
    await ctx.scheduler.runAfter(0, internal.automationRuntime.dispatch, { projectId, source: "run.failed", title: "A run failed", message: `Run ${runId} ${run.waitingForTry ? "stopped after a failed model call" : "ended in an error"}${environment ? ` in ${environment}` : ""}.`, data: { runId, environment } });
    return true;
  },
});

/**
 * How long a run may wait for the try that must follow a failed one before it counts as failed. A step is sent when
 * it ends, so a slow model call is silent while it runs: the model clients give up after 10 minutes and try up to
 * three times, and an hour leaves room for that and for the pauses between tries.
 */
export const NEXT_TRY_WAIT_MS = 60 * 60_000;
/** A failed try older than this is imported history, and nobody is told that such a run stopped. */
const NEXT_TRY_MAX_AGE_MS = 24 * 60 * 60_000;

/** Marks a run failed when the try that had to follow a failed one never came: the agent was stopped in between. */
export const failIfNoNextTry = internalMutation({
  args: { runDocId: v.id("agentRuns"), failedTryEndedAt: v.string() },
  handler: async (ctx, { runDocId, failedTryEndedAt }) => {
    const run = await ctx.db.get(runDocId);
    if (!run || run.status !== "running" || run.waitingForTry !== failedTryEndedAt) return false;
    // It counts as failed from now, because an hour ago nobody could know.
    await patchRun(ctx, run, { status: "failed", finishedAt: failedTryEndedAt, failedAt: Date.now(), failureCheck: await scheduleFailureCheck(ctx, runDocId, run.failureCheck) });
    // An error step gets its alert from ingest. Nothing was sent here, so the alert (email and chat) is recorded with the failure.
    await recordAlert(ctx, {
      projectId: run.projectId, runId: run.runId, type: "run_failed", triggeredAt: new Date().toISOString(),
      message: "The run stopped after a failed model call. The next try never arrived.",
    });
    return true;
  },
});

/** Changes a run and keeps the counters behind alert rules in step with it. */
async function patchRun(ctx: MutationCtx, run: Doc<"agentRuns">, patch: Partial<Doc<"agentRuns">>, step?: { at: number; costUsd: number; failedSteps: number; unknownCostSteps: number }) {
  await ctx.db.patch(run._id, patch);
  await countForAlerts(ctx, run, { ...run, ...patch }, step);
}

/**
 * What a group of steps has read and changed so far. Each run is then read once and written once at the end, and the
 * month's counter is written once per run, however many steps the group holds.
 */
type Group = {
  runs: Map<string, Doc<"agentRuns">>;
  changed: Set<string>;
  /** New steps per run, with the run's place in the month's count from before the group changed it. */
  newSpans: Map<string, { spans: number; position: ReturnType<typeof countPosition> }>;
  active: Set<Id<"projects">>;
};

const groupKey = (step: { projectId: Id<"projects">; runId: string }) => `${step.projectId} ${step.runId}`;
const countPosition = (run: Doc<"agentRuns">) => ({ createdAt: run.createdAt ?? run.startedAt, creationTime: run._creationTime });

async function saveGroup(ctx: MutationCtx, group: Group) {
  for (const key of group.changed) {
    const { _id, _creationTime, ...fields } = group.runs.get(key)!;
    void _creationTime;
    await ctx.db.replace(_id, fields);
  }
  for (const [key, { spans, position }] of group.newSpans) {
    const run = group.runs.get(key)!;
    await countSpans(ctx, run.projectId, position, run.testTrace, spans);
  }
}

async function upsertRunSummary(
  ctx: MutationCtx,
  args: {
    runId: string;
    projectId: Id<"projects">;
    costUsd: number;
    spanType: string;
    createdAt: string;
    modelId?: string;
    sessionId?: string;
    environment?: string;
    release?: string;
    spanId?: string;
    testTrace?: boolean;
    guardStop?: string;
    latencyMs?: number;
    stepFailed?: boolean;
    closesRun?: boolean;
    costUnknown?: boolean;
    nextTryExpected?: boolean;
  },
  group?: Group,
) {
  const sessionId = args.sessionId?.trim() || undefined;
  const isFailed = args.spanType === "error";
  const isCompleted = args.spanType === "run_end";
  const status = isFailed ? "failed" : isCompleted ? "completed" : "running";
  // createdAt is when a step started, so a terminal span ends after its latency. The root that closes a
  // run starts first and ends last, so comparing end times lets it outrank the errors recorded inside it.
  const latencyMs = Number.isFinite(args.latencyMs) && (args.latencyMs ?? 0) > 0 ? args.latencyMs! : 0;
  const endsAt = latencyMs ? new Date(Date.parse(args.createdAt) + latencyMs).toISOString() : args.createdAt;
  const finishedAt = isFailed || isCompleted ? endsAt : undefined;
  const failedAt = isFailed ? Math.min(Date.parse(endsAt), Date.now()) : undefined;
  const failedRoot = isFailed && args.closesRun ? 1 : 0;
  const failedStep = !failedRoot && (isFailed || args.stepFailed) ? 1 : 0;
  const nextTryExpected = args.nextTryExpected && status === "running" && Date.now() - Date.parse(args.createdAt) < NEXT_TRY_MAX_AGE_MS;
  const checkNextTry = (runDocId: Id<"agentRuns">) =>
    ctx.scheduler.runAfter(NEXT_TRY_WAIT_MS, internal.agentRuns.failIfNoNextTry, { runDocId, failedTryEndedAt: endsAt });

  const key = groupKey(args);
  const existing = group?.runs.get(key) ?? await ctx.db
    .query("agentRuns")
    .withIndex("by_projectId_and_runId", (q) =>
      q.eq("projectId", args.projectId).eq("runId", args.runId),
    )
    .unique();
  if (existing) group?.runs.set(key, existing);

  const rememberedAt = existing && args.spanId ? indexOfSpanId(existing.recentSpanIds, args.spanId) : -1;
  if (existing && rememberedAt >= 0) {
    // The answer to the first write can get lost, so the step that opened the run is told so again. Only known while all its step ids are kept.
    const opened = existing.recentSpanIds?.length === existing.spanCount && rememberedAt === 0;
    return { id: existing._id, created: opened };
  }
  // The SDK's note that a step is still open is no step of its own. It only opens the run when nothing else has.
  const isNote = args.spanType === "unfinished" && Boolean(args.spanId?.endsWith(":unfinished"));
  if (existing && isNote) return { id: existing._id, created: false };
  if (!group?.active.has(args.projectId)) await touchProjectActivity(ctx, args.projectId);
  group?.active.add(args.projectId);
  const position = existing ? countPosition(existing) : { createdAt: args.createdAt, creationTime: Number.MAX_SAFE_INTEGER };
  if (!isNote && group) {
    const counted = group.newSpans.get(key) ?? { spans: 0, position };
    group.newSpans.set(key, { ...counted, spans: counted.spans + 1 });
  }
  const recentSpanIds = args.spanId && !isNote
    ? rememberSpanId(existing?.recentSpanIds, args.spanId)
    : existing?.recentSpanIds;

  if (!existing) {
    const id = await ctx.db.insert("agentRuns", {
      runId: args.runId,
      projectId: args.projectId,
      status,
      spanCount: isNote ? 0 : 1,
      totalCostUsd: args.costUsd,
      startedAt: args.createdAt,
      finishedAt,
      lastSpanAt: args.createdAt,
      primaryModel: args.modelId || undefined,
      createdAt: args.createdAt,
      updatedAt: args.createdAt,
      sessionId,
      environment: args.environment,
      release: args.release,
      recentSpanIds,
      testTrace: args.testTrace || undefined,
      guardStop: args.guardStop,
      errorCount: isFailed ? 1 : undefined,
      failedSteps: failedStep || undefined,
      failedRoots: failedRoot || undefined,
      unknownCostSteps: args.costUnknown ? 1 : undefined,
      failedAt,
      waitingForTry: nextTryExpected ? endsAt : undefined,
    });
    if (nextTryExpected) await checkNextTry(id);
    if (!isNote && !group) await countSpans(ctx, args.projectId, position, args.testTrace);
    const run = (await ctx.db.get(id))!;
    await countForAlerts(ctx, null, run, { at: Date.parse(endsAt), costUsd: args.costUsd, failedSteps: failedStepTotal(run), unknownCostSteps: args.costUnknown ? 1 : 0 });
    if (status === "failed") {
      run.failureCheck = await scheduleFailureCheck(ctx, id, undefined);
      await ctx.db.patch(id, { failureCheck: run.failureCheck });
    }
    group?.runs.set(key, run);
    return { id, created: true };
  }

  // A run's status follows its latest terminal span by time, so a retry that succeeds after an
  // error completes the run, and spans that arrive out of order cannot undo a later outcome.
  // Runs stored before errorCount existed count their earlier failure as one error.
  const priorErrors = existing.errorCount ?? (existing.status === "failed" && !existing.waitingForTry ? 1 : 0);
  const errorCount = isFailed ? priorErrors + 1 : existing.errorCount;
  const isLaterTerminal =
    finishedAt !== undefined && (existing.finishedAt === undefined || finishedAt > existing.finishedAt);
  // Spans can be stored out of order, so the run's time range only ever widens.
  const isLater = args.createdAt >= (existing.lastSpanAt ?? "");
  // The missing try came after all: the run was slow, not stopped.
  const triedAgain = existing.waitingForTry !== undefined && args.createdAt >= existing.waitingForTry;
  const resumes = existing.status === "failed" && triedAgain && status === "running";
  const nextStatus =
    existing.status === "cancelled"
      ? existing.status
      : existing.status === "running" || isLaterTerminal || resumes
        ? status
        : existing.status;
  // Only a step that starts once the failed try has ended is the next one. Steps recorded inside the try start before that.
  const startsWait = nextTryExpected && nextStatus === "running" && (existing.lastSpanAt ?? "") < endsAt;
  const waitingForTry = startsWait ? endsAt : triedAgain || finishedAt !== undefined ? undefined : existing.waitingForTry;
  // Each time the run turns failed it gets a new failure check; the check stays quiet if a retry recovers the run first.
  const failureCheck =
    nextStatus === "failed" && existing.status !== "failed"
      ? await scheduleFailureCheck(ctx, existing._id, existing.failureCheck)
      : existing.failureCheck;
  // Runs stored before failed steps were kept count the errors known so far.
  const failures = {
    failedSteps: (existing.failedSteps ?? (existing.failedRoots === undefined ? priorErrors : 0)) + failedStep || undefined,
    failedRoots: (existing.failedRoots ?? 0) + failedRoot || undefined,
  };
  const patch: Partial<Doc<"agentRuns">> = {
    ...failures,
    status: nextStatus,
    spanCount: existing.spanCount + 1,
    totalCostUsd: existing.totalCostUsd + args.costUsd,
    unknownCostSteps: args.costUnknown ? (existing.unknownCostSteps ?? 0) + 1 : existing.unknownCostSteps,
    startedAt: args.createdAt < existing.startedAt ? args.createdAt : existing.startedAt,
    lastSpanAt: isLater ? args.createdAt : existing.lastSpanAt,
    finishedAt: isLaterTerminal ? finishedAt : resumes ? undefined : existing.finishedAt,
    waitingForTry,
    errorCount,
    failedAt: nextStatus !== "failed" ? undefined : existing.status === "failed" ? existing.failedAt : failedAt,
    failureCheck,
    primaryModel: existing.primaryModel ?? args.modelId ?? undefined,
    sessionId: existing.sessionId || sessionId,
    environment: existing.environment ?? args.environment,
    release: existing.release ?? args.release,
    updatedAt: isLater ? args.createdAt : existing.updatedAt,
    recentSpanIds,
    guardStop: existing.guardStop ?? args.guardStop,
  };
  const step = { at: Date.parse(endsAt), costUsd: args.costUsd, failedSteps: failedStepTotal({ ...existing, ...failures }) - failedStepTotal({ ...existing, errorCount: priorErrors }), unknownCostSteps: args.costUnknown ? 1 : 0 };
  if (group) {
    const run = { ...existing, ...patch };
    group.runs.set(key, run);
    group.changed.add(key);
    await countForAlerts(ctx, existing, run, step);
  } else {
    await patchRun(ctx, existing, patch, step);
    await countSpans(ctx, args.projectId, position, existing.testTrace);
  }
  if (startsWait) await checkNextTry(existing._id);
  return { id: existing._id, created: false };
}

const runStep = {
  runId: v.string(),
  projectId: v.id("projects"),
  costUsd: v.number(),
  spanType: v.string(),
  createdAt: v.string(),
  modelId: v.optional(v.string()),
  sessionId: v.optional(v.string()),
  environment: v.optional(v.string()),
  release: v.optional(v.string()),
  spanId: v.optional(v.string()),
  testTrace: v.optional(v.boolean()),
  guardStop: v.optional(v.string()),
  latencyMs: v.optional(v.number()),
  // The step itself failed, whatever its type. Only an `error` step ends the run.
  stepFailed: v.optional(v.boolean()),
  // An `error` step with no parent. It closes the run and repeats a failure recorded inside it.
  closesRun: v.optional(v.boolean()),
  // The step's cost is not known, so its costUsd of 0 does not mean free.
  costUnknown: v.optional(v.boolean()),
  // A failed model call after which the SDK always sends another step.
  nextTryExpected: v.optional(v.boolean()),
};

export const upsertRunFromSpan = mutation({
  args: { serverSecret: v.string(), ...runStep },
  handler: async (ctx, { serverSecret, ...args }) => {
    requireServer(serverSecret);
    return await upsertRunSummary(ctx, args);
  },
});

/** Adds the steps to their runs in the given order, all or none. Returns for each step whether it opened its run. */
export const upsertRunsFromSpans = mutation({
  args: { serverSecret: v.string(), steps: v.array(v.object(runStep)) },
  handler: async (ctx, { serverSecret, steps }) => {
    requireServer(serverSecret);
    const created: boolean[] = [];
    const group: Group = { runs: new Map(), changed: new Set(), newSpans: new Map(), active: new Set() };
    for (const step of steps) created.push((await upsertRunSummary(ctx, step, group)).created);
    await saveGroup(ctx, group);
    return created;
  },
});

/** Runs that ended longer ago than this were marked late, for example because labelling was off. They count from their own time. */
const FLAG_IS_NEWS_MS = 60 * 60_000;

/**
 * Notes that the answers of these runs look wrong, once per run, so an alert rule can count them. A run that just ended
 * counts from now, because marking takes a few minutes and a short window would miss it. An older one
 * counts from when it ended, so marking old runs sets off no rule whose window has passed.
 */
export const markFlagged = mutation({
  args: { serverSecret: v.string(), projectId: v.id("projects"), runIds: v.array(v.string()) },
  handler: async (ctx, { serverSecret, projectId, runIds }) => {
    requireServer(serverSecret);
    const now = Date.now();
    for (const runId of new Set(runIds)) {
      const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", runId)).first();
      if (!run || run.flaggedAt !== undefined) continue;
      const ended = Date.parse(run.finishedAt ?? run.lastSpanAt ?? run.startedAt);
      await patchRun(ctx, run, { flaggedAt: ended > now - FLAG_IS_NEWS_MS ? now : ended });
    }
  },
});

export const getFirstRunForProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    return await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
      .order("asc")
      .first();
  },
});

export const getRecentRunsByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return [];

    return await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(25);
  },
});

/** Per-day run and failure counts plus p95 duration over the overview's whole date range. */
export const getRunTrendByProject = query({
  args: { projectId: v.id("projects"), days: v.number(), limit: v.optional(v.number()) },
  handler: async (ctx, { projectId, days, limit }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    const range = Math.min(Math.max(Math.floor(days) || 1, 1), 90);
    const cap = Math.min(Math.max(Math.floor(limit ?? RUN_TREND_LIMIT), 1), RUN_TREND_LIMIT);
    const now = new Date();
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (range - 1) * 86_400_000).toISOString();
    const runs = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gte("createdAt", since))
      .order("desc")
      .take(cap + 1);
    const counted = runs.slice(0, cap);

    return {
      days: bucketRunsByDay(range, counted, now),
      p95DurationMs: p95DurationMs(counted),
      capped: runs.length > cap,
    };
  },
});

export const getRunsPageByProject = query({
  args: {
    projectId: v.id("projects"),
    status: v.union(
      v.literal("all"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    primaryModel: v.optional(v.string()),
    sessionId: v.optional(v.string()),
    environment: v.optional(v.string()),
    release: v.optional(v.string()),
    startedAtAfter: v.optional(v.string()),
    minCostUsd: v.optional(v.number()),
    minSpanCount: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { projectId, status, primaryModel, sessionId, environment, release, startedAtAfter, minCostUsd, minSpanCount, paginationOpts }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return {
        page: [],
        isDone: true,
        continueCursor: "",
      };
    }

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) {
      return {
        page: [],
        isDone: true,
        continueCursor: "",
      };
    }

    // Runs past the plan's history window stay hidden even before the daily purge removes them.
    const days = effectiveRetentionDays(projectPlanTier(project, Date.now()), project.retentionDays);
    const now = Date.now();
    const withinWindow = <T extends { page: { createdAt?: string; startedAt: string }[] }>(result: T): T => ({
      ...result,
      page: result.page.filter((run) => isWithinRetention(run, days, now)),
    });

    if (status !== "all") {
      return withinWindow(await ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_status", (q) =>
          q.eq("projectId", projectId).eq("status", status),
        )
        .filter((q) => q.and(
          ...(primaryModel ? [q.eq(q.field("primaryModel"), primaryModel)] : []),
          ...(sessionId ? [q.eq(q.field("sessionId"), sessionId)] : []),
          ...(environment ? [q.eq(q.field("environment"), environment)] : []),
          ...(release ? [q.eq(q.field("release"), release)] : []),
          ...(startedAtAfter ? [q.gte(q.field("startedAt"), startedAtAfter)] : []),
          ...(minCostUsd !== undefined ? [q.gte(q.field("totalCostUsd"), minCostUsd)] : []),
          ...(minSpanCount !== undefined ? [q.gte(q.field("spanCount"), minSpanCount)] : []),
        ))
        .order("desc")
        .paginate(paginationOpts));
    }

    // Pick the narrowest index for the equality filters so the page does not scan every run in the project.
    const base = ctx.db.query("agentRuns");
    const indexed = sessionId
      ? base.withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", sessionId))
      : environment
        ? base.withIndex("by_projectId_environment_createdAt", (q) => q.eq("projectId", projectId).eq("environment", environment))
        : base.withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId));
    return withinWindow(await indexed
      .filter((q) => q.and(
        ...(primaryModel ? [q.eq(q.field("primaryModel"), primaryModel)] : []),
        ...(sessionId && environment ? [q.eq(q.field("environment"), environment)] : []),
        ...(release ? [q.eq(q.field("release"), release)] : []),
        ...(startedAtAfter ? [q.gte(q.field("startedAt"), startedAtAfter)] : []),
        ...(minCostUsd !== undefined ? [q.gte(q.field("totalCostUsd"), minCostUsd)] : []),
        ...(minSpanCount !== undefined ? [q.gte(q.field("spanCount"), minSpanCount)] : []),
      ))
      .order("desc")
      .paginate(paginationOpts));
  },
});

export const getRunCountsByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) {
      return null;
    }

    const [all, running, completed, failed, cancelled] = await Promise.all([
      ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
        .take(MAX_COUNTABLE_RUNS + 1),
      ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_status", (q) =>
          q.eq("projectId", projectId).eq("status", "running"),
        )
        .take(MAX_COUNTABLE_RUNS + 1),
      ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_status", (q) =>
          q.eq("projectId", projectId).eq("status", "completed"),
        )
        .take(MAX_COUNTABLE_RUNS + 1),
      ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_status", (q) =>
          q.eq("projectId", projectId).eq("status", "failed"),
        )
        .take(MAX_COUNTABLE_RUNS + 1),
      ctx.db
        .query("agentRuns")
        .withIndex("by_projectId_status", (q) =>
          q.eq("projectId", projectId).eq("status", "cancelled"),
        )
        .take(MAX_COUNTABLE_RUNS + 1),
    ]);

    return {
      all: Math.min(all.length, MAX_COUNTABLE_RUNS),
      running: Math.min(running.length, MAX_COUNTABLE_RUNS),
      completed: Math.min(completed.length, MAX_COUNTABLE_RUNS),
      failed: Math.min(failed.length, MAX_COUNTABLE_RUNS),
      cancelled: Math.min(cancelled.length, MAX_COUNTABLE_RUNS),
      capped:
        all.length > MAX_COUNTABLE_RUNS ||
        running.length > MAX_COUNTABLE_RUNS ||
        completed.length > MAX_COUNTABLE_RUNS ||
        failed.length > MAX_COUNTABLE_RUNS ||
        cancelled.length > MAX_COUNTABLE_RUNS,
      cappedByStatus: {
        all: all.length > MAX_COUNTABLE_RUNS,
        running: running.length > MAX_COUNTABLE_RUNS,
        completed: completed.length > MAX_COUNTABLE_RUNS,
        failed: failed.length > MAX_COUNTABLE_RUNS,
        cancelled: cancelled.length > MAX_COUNTABLE_RUNS,
      },
    };
  },
});

export const cancelRun = mutation({
  args: {
    projectId: v.id("projects"),
    runId: v.string(),
  },
  handler: async (ctx, { projectId, runId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) {
      throw new Error("Project not found or access denied");
    }
    if (!roleCanChange(project, identity)) {
      throw new Error("Developer access required");
    }

    const run = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) =>
        q.eq("projectId", projectId).eq("runId", runId),
      )
      .unique();

    if (!run) {
      throw new Error("Run not found");
    }

    if (run.status !== "running") {
      return {
        status: run.status,
        changed: false,
      };
    }

    const now = new Date().toISOString();
    await patchRun(ctx, run, {
      status: "cancelled",
      finishedAt: now,
      lastSpanAt: run.lastSpanAt ?? now,
      updatedAt: now,
    });

    return {
      status: "cancelled" as const,
      changed: true,
    };
  },
});

export const getProjectOnboardingState = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    let firstRun = null;
    for await (const run of ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
      .order("asc")) {
      if (!isSetupCheckRun(run.runId)) {
        firstRun = run;
        break;
      }
    }
    // Recent run ids let the client tell real runs from setup-check runs.
    const recentRuns = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(20);

    return {
      projectId: project._id,
      projectName: project.name,
      apiKeyPrefix: project.apiKeyPrefix,
      apiKeyLast4: project.apiKeyLast4,
      onboardingStep: project.onboardingStep ?? null,
      onboardingDismissedAt: project.onboardingDismissedAt ?? null,
      onboardingSdk: project.onboardingSdk ?? null,
      hasReceivedFirstSpan: firstRun !== null,
      firstRunId: firstRun?.runId ?? null,
      recentRunIds: recentRuns.map((run) => run.runId),
      firstSpanAt: firstRun?.createdAt ?? firstRun?.startedAt ?? null,
    };
  },
});

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return [];

    return await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId))
      .order("desc")
      .take(50);
  },
});

/** Unchecked lookup for the beta smoke script (run through the Convex CLI). Dashboards use `getByRunIdForViewer`. */
export const getByRunId = internalQuery({
  args: { runId: v.string(), projectId: v.id("projects") },
  handler: async (ctx, { runId, projectId }) => {
    return await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) =>
        q.eq("projectId", projectId).eq("runId", runId),
      )
      .unique();
  },
});

export const getByRunIdForViewer = query({
  args: { runId: v.string(), projectId: v.id("projects") },
  handler: async (ctx, { runId, projectId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const project = await ctx.db.get(projectId);
    if (!project || !canAccessProject(project, identity)) return null;

    return await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_and_runId", (q) =>
        q.eq("projectId", projectId).eq("runId", runId),
      )
      .unique();
  },
});

/** Longest window one end-user cost report covers: a full quarter. */
export const MAX_END_USER_RANGE_DAYS = 92;

/**
 * Cost per end user for runs created in [from, to), so builders can bill their own users.
 * A run belongs to the end user of its session; runs without one are summed under `null`.
 * At most `scanLimit` runs are read; `truncated` says the totals are a lower bound.
 */
export const endUserCosts = internalQuery({
  args: { projectId: v.id("projects"), from: v.string(), to: v.string(), scanLimit: v.optional(v.number()) },
  handler: (ctx, { projectId, from, to, scanLimit }) => sumEndUserCosts(ctx, projectId, from, to, scanLimit),
});

/**
 * The same report for the project an active API key belongs to. Runs older than the project keeps
 * (plan or own retention window) are left out, so the report matches what the dashboard shows.
 */
export const endUserCostsByApiKey = query({
  args: { apiKeyHash: v.string(), from: v.string(), to: v.string() },
  handler: async (ctx, { apiKeyHash, from, to }) => {
    const project = await projectForKeyHash(ctx, apiKeyHash);
    if (!project || !keyAllows(project, "read", Date.now())) return null;
    const days = effectiveRetentionDays(projectPlanTier(project, Date.now()), project.retentionDays);
    const fromMs = Date.parse(from);
    const keptFromMs = days === null ? fromMs : Math.max(fromMs, Date.now() - days * 24 * 60 * 60_000);
    if (keptFromMs >= Date.parse(to)) return { users: [], truncated: false };
    return await sumEndUserCosts(ctx, project._id, new Date(keptFromMs).toISOString(), to);
  },
});

async function sumEndUserCosts(ctx: QueryCtx, projectId: Id<"projects">, from: string, to: string, scanLimit?: number) {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs) || toMs <= fromMs) throw new Error("from must be a date before to");
  if (toMs - fromMs > MAX_END_USER_RANGE_DAYS * 24 * 60 * 60_000) throw new Error(`The range can be at most ${MAX_END_USER_RANGE_DAYS} days`);
  const limit = Math.min(scanLimit ?? MAX_RUNS_SCANNED, MAX_RUNS_SCANNED);
  const fromIso = new Date(fromMs).toISOString();
  const toIso = new Date(toMs).toISOString();
  const runs = await ctx.db.query("agentRuns")
    .withIndex("by_projectId_createdAt", (q) => q.eq("projectId", projectId).gte("createdAt", fromIso).lt("createdAt", toIso))
    .take(limit + 1);
  const truncated = runs.length > limit;

  const endUserBySession = new Map<string, string | null>();
  const totals = new Map<string | null, { endUserId: string | null; costUsd: number; runs: number; failedRuns: number }>();
  for (const run of runs.slice(0, limit)) {
    let endUserId: string | null = null;
    if (run.sessionId) {
      if (!endUserBySession.has(run.sessionId)) {
        const session = await ctx.db.query("sessions")
          .withIndex("by_projectId_and_sessionId", (q) => q.eq("projectId", projectId).eq("sessionId", run.sessionId!))
          .first();
        endUserBySession.set(run.sessionId, session?.endUserId ?? null);
      }
      endUserId = endUserBySession.get(run.sessionId) ?? null;
    }
    const row = totals.get(endUserId) ?? { endUserId, costUsd: 0, runs: 0, failedRuns: 0 };
    row.costUsd += run.totalCostUsd;
    row.runs += 1;
    if (run.status === "failed") row.failedRuns += 1;
    totals.set(endUserId, row);
  }
  const users = [...totals.values()].sort((a, b) => b.costUsd - a.costUsd);
  return { users, truncated };
}
