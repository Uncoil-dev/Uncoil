import { countSpan } from "./monthlySpans";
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
import { sampleBucket } from "../src/lib/sample-bucket";
import { isInternalProject } from "../src/lib/internal-test";
import { recordAlert, resolveRunFailedAlert } from "./alerts";

const MAX_COUNTABLE_RUNS = 1000;
/** How many recent span ids a run remembers to recognise a span that is delivered again. */
export const RECENT_SPAN_ID_LIMIT = 100;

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
    await ctx.scheduler.runAfter(0, internal.automationRuntime.dispatch, { projectId, source: "run.failed", title: "A run failed", message: `Run ${runId} ${run.wentQuiet ? "stopped after a failed step" : "ended in an error"}${environment ? ` in ${environment}` : ""}.`, data: { runId, environment } });
    return true;
  },
});

/**
 * How long a run may stay silent after a failed step before it counts as failed. An agent that dies midway
 * never sends its end. Tracing, run labels and "a resolved error came back" use the same five minutes.
 */
export const QUIET_AFTER_FAILURE_MS = 5 * 60_000;
/** A run that died longer ago than this (imported history) is marked failed without telling anyone. */
const QUIET_ANNOUNCE_MAX_AGE_MS = 24 * 60 * 60_000;

/** How many earlier runs to read when judging whether an SDK sampled a run out. */
const SAMPLING_EVIDENCE_RUNS = 100;
/** How many whole runs among those count. Few, so that runs from before a lower sample rate drop out soon. */
const SAMPLING_EVIDENCE_WHOLE_RUNS = 10;

/**
 * Whether a run that only ever sent failed steps may be one its SDK did not keep. With a sample rate below 1 the
 * SDKs still send the failed steps of such a run, but never its good steps or its end, so it can look dead when it
 * went well. The SDKs do not send the rate. They keep a run when its bucket is below the rate, so one of the newest
 * whole runs in the same environment with an equal or higher bucket shows this one was kept too. A project with no
 * whole run yet, such as one whose first agent fails at once, is taken to record everything.
 */
async function looksSampledOut(ctx: MutationCtx, run: Doc<"agentRuns">, now: number) {
  // Only OpenTelemetry leaves a run going after an error step, and it keeps or drops a run as a whole.
  if (run.hadGoodStep || run.errorCount) return false;
  // Runs from the last minutes are left out so that this read does not collide with runs being written.
  const before = new Date(now - QUIET_AFTER_FAILURE_MS).toISOString();
  const recent = await ctx.db
    .query("agentRuns")
    .withIndex("by_projectId_environment_createdAt", (q) => q.eq("projectId", run.projectId).eq("environment", run.environment).lt("createdAt", before))
    .order("desc")
    .take(SAMPLING_EVIDENCE_RUNS);
  const whole = recent.filter((other) => (other.hadGoodStep || other.status === "completed") && !other.testTrace && !isSetupCheckRun(other.runId)).slice(0, SAMPLING_EVIDENCE_WHOLE_RUNS);
  const bucket = sampleBucket(run.runId);
  return whole.length > 0 && whole.every((other) => sampleBucket(other.runId) < bucket);
}

/**
 * Marks a run failed when the last step to end was a failed one and nothing has arrived since. A run whose last
 * step went well may be slow or waiting for a person, so it is left alone. So is a run that looks
 * sampled out (see `looksSampledOut`). One check waits per run: it runs once after a failed step and again only
 * while the run keeps sending.
 */
export const failIfQuiet = internalMutation({
  args: { runDocId: v.id("agentRuns") },
  handler: async (ctx, { runDocId }) => {
    const run = await ctx.db.get(runDocId);
    if (!run) return false;
    if (run.status !== "running" || run.failedStepHeardAt === undefined) {
      await ctx.db.patch(runDocId, { quietCheckPending: undefined });
      return false;
    }
    const now = Date.now();
    const wait = run.failedStepHeardAt + QUIET_AFTER_FAILURE_MS - now;
    if (wait > 0) {
      await ctx.scheduler.runAfter(wait, internal.agentRuns.failIfQuiet, { runDocId });
      return false;
    }
    if (await looksSampledOut(ctx, run, now)) {
      await ctx.db.patch(runDocId, { quietCheckPending: undefined });
      return false;
    }
    const finishedAt = run.lastStepEndedAt ?? run.lastSpanAt ?? run.startedAt;
    const failedAt = Math.min(Date.parse(finishedAt) + QUIET_AFTER_FAILURE_MS, now);
    const announce = now - failedAt < QUIET_ANNOUNCE_MAX_AGE_MS;
    await patchRun(ctx, run, {
      status: "failed", finishedAt, failedAt, wentQuiet: true, quietCheckPending: undefined,
      ...(announce ? { failureCheck: await scheduleFailureCheck(ctx, runDocId, run.failureCheck) } : {}),
    });
    if (announce) {
      await recordAlert(ctx, {
        projectId: run.projectId, runId: run.runId, type: "run_failed", triggeredAt: new Date(now).toISOString(),
        message: "The run stopped after a failed step and has sent nothing for 5 minutes.",
      });
    }
    return true;
  },
});

/** Changes a run and keeps the counters behind alert rules in step with it. */
async function patchRun(ctx: MutationCtx, run: Doc<"agentRuns">, patch: Partial<Doc<"agentRuns">>, step?: { at: number; costUsd: number; failedSteps: number; unknownCostSteps: number }) {
  await ctx.db.patch(run._id, patch);
  await countForAlerts(ctx, run, { ...run, ...patch }, step);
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
    stepWentWell?: boolean;
    costUnknown?: boolean;
    endedAtNano?: string;
  },
) {
  const existing = await ctx.db
    .query("agentRuns")
    .withIndex("by_projectId_and_runId", (q) =>
      q.eq("projectId", args.projectId).eq("runId", args.runId),
    )
    .unique();

  const sessionId = args.sessionId?.trim() || undefined;
  const isError = args.spanType === "error";
  // An error step inside a run that goes on is an ordinary failed step: the run can still recover, end or go quiet.
  // Once the run has ended nothing more is waited for, so an error after that fails it.
  const isFailed = isError && (args.closesRun !== false || existing?.status === "completed");
  const stepFailed = isError || args.stepFailed;
  const isCompleted = args.spanType === "run_end";
  const status = isFailed ? "failed" : isCompleted ? "completed" : "running";
  // createdAt is when a step started, so a terminal span ends after its latency. The root that closes a
  // run starts first and ends last, so comparing end times lets it outrank the errors recorded inside it.
  const latencyMs = Number.isFinite(args.latencyMs) && (args.latencyMs ?? 0) > 0 ? args.latencyMs! : 0;
  const endsAt = latencyMs ? new Date(Date.parse(args.createdAt) + latencyMs).toISOString() : args.createdAt;
  const finishedAt = isFailed || isCompleted ? endsAt : undefined;
  const now = Date.now();
  const failedAt = isFailed ? Math.min(Date.parse(endsAt), now) : undefined;
  const failedRoot = isFailed && args.closesRun ? 1 : 0;
  const failedStep = !failedRoot && stepFailed ? 1 : 0;

  if (existing && args.spanId && existing.recentSpanIds?.includes(args.spanId)) {
    // The answer to the first write can get lost, so the step that opened the run is told so again. Only known while all its step ids are kept.
    const opened = existing.recentSpanIds.length === existing.spanCount && existing.recentSpanIds[0] === args.spanId;
    return { id: existing._id, created: opened };
  }
  await touchProjectActivity(ctx, args.projectId);
  const recentSpanIds = args.spanId
    ? [...(existing?.recentSpanIds ?? []), args.spanId].slice(-RECENT_SPAN_ID_LIMIT)
    : existing?.recentSpanIds;

  if (!existing) {
    const id = await ctx.db.insert("agentRuns", {
      runId: args.runId,
      projectId: args.projectId,
      status,
      spanCount: 1,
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
      errorCount: isError ? 1 : undefined,
      failedSteps: failedStep || undefined,
      failedRoots: failedRoot || undefined,
      unknownCostSteps: args.costUnknown ? 1 : undefined,
      failedAt,
      lastStepEndedAt: endsAt,
      lastStepStartedAt: args.createdAt,
      lastStepEndedAtNano: args.endedAtNano,
      failedStepHeardAt: status === "running" && stepFailed ? now : undefined,
      hadGoodStep: args.stepWentWell || undefined,
      quietCheckPending: (status === "running" && stepFailed) || undefined,
    });
    await countSpan(ctx, args.projectId, { createdAt: args.createdAt, creationTime: Number.MAX_SAFE_INTEGER }, args.testTrace);
    const run = (await ctx.db.get(id))!;
    await countForAlerts(ctx, null, run, { at: Date.parse(endsAt), costUsd: args.costUsd, failedSteps: failedStepTotal(run), unknownCostSteps: args.costUnknown ? 1 : 0 });
    if (status === "failed") await ctx.db.patch(id, { failureCheck: await scheduleFailureCheck(ctx, id, undefined) });
    else if (status === "running" && stepFailed) await ctx.scheduler.runAfter(QUIET_AFTER_FAILURE_MS, internal.agentRuns.failIfQuiet, { runDocId: id });
    return { id, created: true };
  }

  // A run's status follows its latest terminal span by time, so a retry that succeeds after an
  // error completes the run, and spans that arrive out of order cannot undo a later outcome.
  // Runs stored before errorCount existed count their earlier failure as one error.
  const priorErrors = existing.errorCount ?? (existing.status === "failed" && !existing.wentQuiet ? 1 : 0);
  const errorCount = isError ? priorErrors + 1 : existing.errorCount;
  // A run_end wins a tie: a run can close in the same millisecond as the last error inside it.
  const isLaterTerminal =
    finishedAt !== undefined && (existing.finishedAt === undefined || finishedAt > existing.finishedAt || (isCompleted && (existing.wentQuiet === true || finishedAt === existing.finishedAt)));
  // A step and the one around it often end in the same millisecond and are stored in any order. The exact end time
  // decides then, or without one the start: the step that started earlier is the outer one and ends last.
  const endsLastInTie = args.endedAtNano !== existing.lastStepEndedAtNano
    ? (args.endedAtNano ?? "") > (existing.lastStepEndedAtNano ?? "")
    : args.createdAt <= (existing.lastStepStartedAt ?? args.createdAt);
  const endsLast = endsAt > (existing.lastStepEndedAt ?? "") || (endsAt === existing.lastStepEndedAt && endsLastInTie);
  // A run counted as failed for going quiet was still alive after all if a later step went well.
  const isBack = existing.wentQuiet === true && status === "running" && endsLast && !stepFailed;
  const nextStatus =
    existing.status === "cancelled"
      ? existing.status
      : existing.status === "running" || isLaterTerminal || isBack
        ? status
        : existing.status;

  // Spans can be stored out of order, so the run's time range only ever widens.
  const isLater = args.createdAt >= (existing.lastSpanAt ?? "");
  // Each time the run turns failed it gets a new failure check; the check stays quiet if a retry recovers the run first.
  const failureCheck =
    nextStatus === "failed" && existing.status !== "failed"
      ? await scheduleFailureCheck(ctx, existing._id, existing.failureCheck)
      : existing.failureCheck;
  // While the last step to end is a failed one, note when the run was heard from and keep one check waiting.
  const endedOnFailure = nextStatus === "running" && (endsLast ? Boolean(stepFailed) : existing.failedStepHeardAt !== undefined);
  if (endedOnFailure && !existing.quietCheckPending) {
    await ctx.scheduler.runAfter(QUIET_AFTER_FAILURE_MS, internal.agentRuns.failIfQuiet, { runDocId: existing._id });
  }
  if (existing.wentQuiet && nextStatus !== "failed") await resolveRunFailedAlert(ctx, args.projectId, args.runId);
  // Runs stored before failed steps were kept count the errors known so far.
  const failures = {
    failedSteps: (existing.failedSteps ?? (existing.failedRoots === undefined ? priorErrors : 0)) + failedStep || undefined,
    failedRoots: (existing.failedRoots ?? 0) + failedRoot || undefined,
  };
  await patchRun(ctx, existing, {
    ...failures,
    status: nextStatus,
    spanCount: existing.spanCount + 1,
    totalCostUsd: existing.totalCostUsd + args.costUsd,
    unknownCostSteps: args.costUnknown ? (existing.unknownCostSteps ?? 0) + 1 : existing.unknownCostSteps,
    startedAt: args.createdAt < existing.startedAt ? args.createdAt : existing.startedAt,
    lastSpanAt: isLater ? args.createdAt : existing.lastSpanAt,
    finishedAt: isBack ? undefined : isLaterTerminal ? finishedAt : existing.finishedAt,
    errorCount,
    failedAt: nextStatus !== "failed" ? undefined : existing.status === "failed" ? existing.failedAt : failedAt,
    lastStepEndedAt: endsLast ? endsAt : existing.lastStepEndedAt,
    lastStepStartedAt: endsLast ? args.createdAt : existing.lastStepStartedAt,
    lastStepEndedAtNano: endsLast ? args.endedAtNano : existing.lastStepEndedAtNano,
    failedStepHeardAt: endedOnFailure ? now : undefined,
    hadGoodStep: existing.hadGoodStep || args.stepWentWell || undefined,
    quietCheckPending: endedOnFailure || existing.quietCheckPending,
    wentQuiet: nextStatus === "failed" && !isLaterTerminal ? existing.wentQuiet : undefined,
    failureCheck,
    primaryModel: existing.primaryModel ?? args.modelId ?? undefined,
    sessionId: existing.sessionId || sessionId,
    environment: existing.environment ?? args.environment,
    release: existing.release ?? args.release,
    updatedAt: isLater ? args.createdAt : existing.updatedAt,
    recentSpanIds,
    guardStop: existing.guardStop ?? args.guardStop,
  }, { at: Date.parse(endsAt), costUsd: args.costUsd, failedSteps: failedStepTotal({ ...existing, ...failures }) - failedStepTotal({ ...existing, errorCount: priorErrors }), unknownCostSteps: args.costUnknown ? 1 : 0 });

  await countSpan(ctx, args.projectId, { createdAt: existing.createdAt ?? existing.startedAt, creationTime: existing._creationTime }, existing.testTrace);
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
  // The step itself failed, whatever its type. Only an `error` step can end the run.
  stepFailed: v.optional(v.boolean()),
  // An `error` step with no parent. It closes the run and repeats a failure recorded inside it.
  // False for an `error` step inside a run that goes on, as OpenTelemetry sends them.
  closesRun: v.optional(v.boolean()),
  // The step carries no error of any kind.
  stepWentWell: v.optional(v.boolean()),
  // The step's cost is not known, so its costUsd of 0 does not mean free.
  costUnknown: v.optional(v.boolean()),
  // The exact end in nanoseconds since 1970, when the sender gives one. Only used between steps that end in the same millisecond.
  endedAtNano: v.optional(v.string()),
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
    for (const step of steps) created.push((await upsertRunSummary(ctx, step)).created);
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
