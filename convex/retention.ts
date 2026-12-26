import { mutation, query } from "./functions";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import { historyPlanTier } from "../src/lib/held-history";
import { effectiveExperimentRetentionDays, effectiveRetentionDays } from "../src/lib/retention";
import { planDeletesHistory, SELF_HOSTED_TIER } from "../src/lib/self-hosted";
import { internal } from "./_generated/api";
import { hasProjectRows } from "./projectData";
import { canAdminProject } from "./projects";
import { SWEPT_TABLES, clearLinkedToRun, deletesLinkedRecords, sizeOf, spent, sweepOldRows, type LinkedCounts } from "./linkedRecords";

/** Purges cached Convex records older than the requested cutoff.
 * Tinybird retention should be configured separately at the datasource level;
 * this mutation keeps the dashboard's durable summaries aligned with it.
 */
export function isJobAuthorized(jobSecret: string | undefined) {
  const configured = (process.env.UNCOIL_RETENTION_SECRET ?? process.env.TRACIFY_RETENTION_SECRET);
  if (!configured || !jobSecret) return false;
  // Compare every character so the time taken does not reveal how much of a guess was right.
  let diff = configured.length ^ jobSecret.length;
  for (let i = 0; i < configured.length; i++) diff |= configured.charCodeAt(i) ^ (jobSecret.charCodeAt(i) ?? 0);
  return diff === 0;
}

/**
 * The plan whose history a project keeps, which for 30 days after a drop is the earlier plan. Every read of a plan for
 * the clean-up goes through here. Only Uncoil's cloud deletes by plan.
 */
const historyPlan = (project: Doc<"projects">, now: number) => planDeletesHistory() ? historyPlanTier(project, now) : SELF_HOSTED_TIER;

/** What the job needs to know about a project to work out its days (src/lib/retention.ts). */
async function retentionSettings(ctx: QueryCtx, project: Doc<"projects">, now: number) {
  const kept = await ctx.db.query("keptRuns").withIndex("by_projectId_and_keepUntil", (q) => q.eq("projectId", project._id).gt("keepUntil", now)).first();
  return { projectId: project._id, planTier: historyPlan(project, now), retentionDays: project.retentionDays, experimentRetentionDays: project.experimentRetentionDays, hasKeptRuns: kept !== null };
}

/**
 * The job lists all projects once and can then run for a while, so a plan or window may have changed since. Every batch
 * works this out again and the earlier cutoff wins. null means the project has no limit now and nothing may be deleted.
 */
function currentCutoff(days: number | null, olderThan: number, now: number): number | null {
  return days === null ? null : Math.min(olderThan, now - days * 24 * 60 * 60 * 1000);
}

/** One page of projects with the plan and own retention setting; the job works out the days (src/lib/retention.ts). */
export const listProjectsForRetention = query({
  args: { jobSecret: v.string(), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { jobSecret, cursor }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const page = await ctx.db.query("projects").paginate({ numItems: 200, cursor: cursor ?? null });
    const now = Date.now();
    const projects = [];
    for (const project of page.page) projects.push(await retentionSettings(ctx, project, now));
    return { projects, continueCursor: page.isDone ? null : page.continueCursor };
  },
});

/** The same settings for the named projects as they are now, read right before their analytics are deleted. A project that is gone is left out. */
export const currentRetentionSettings = query({
  args: { jobSecret: v.string(), projectIds: v.array(v.id("projects")) },
  handler: async (ctx, { jobSecret, projectIds }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const now = Date.now();
    const projects = await Promise.all(projectIds.slice(0, 200).map((id) => ctx.db.get(id)));
    return await Promise.all(projects.filter((project) => project !== null).map((project) => retentionSettings(ctx, project, now)));
  },
});

/** One page of run ids a project keeps right now, so the analytics purge can leave their steps and scores alone. */
export const listKeptRunIds = query({
  args: { jobSecret: v.string(), projectId: v.id("projects"), cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { jobSecret, projectId, cursor }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const page = await ctx.db
      .query("keptRuns")
      .withIndex("by_projectId_and_keepUntil", (q) => q.eq("projectId", projectId).gt("keepUntil", Date.now()))
      .paginate({ numItems: 2000, cursor: cursor ?? null });
    return { runIds: page.page.map((row) => row.runId), continueCursor: page.isDone ? null : page.continueCursor };
  },
});

/** Saved copies of runs removed per call, by size: one can be 1 MiB, and a mutation stops at 16 MiB read, where a deleted row counts twice. */
const COPY_BYTES_PER_CALL = 4 * 1024 * 1024;
/** Runs removed per call together with what belongs to them. Each takes about nine small reads for that, and a mutation may do 4,096. */
const RUNS_PER_CALL = 200;

export const purgeProjectData = mutation({
  args: { projectId: v.id("projects"), olderThan: v.number(), jobSecret: v.optional(v.string()) },
  handler: async (ctx, { projectId, olderThan: requested, jobSecret }) => {
    const identity = await ctx.auth.getUserIdentity();
    const jobAuthorized = isJobAuthorized(jobSecret);
    if (!identity && !jobAuthorized) throw new Error("Authentication required");
    const project = await ctx.db.get(projectId);
    if (!project) throw new Error("Project not found");
    // Deleting records is an admin action: a plain org member must not be able to purge the project's history.
    if (!jobAuthorized && !(identity && canAdminProject(project, identity))) throw new Error("Project administrator access required");

    const now = Date.now();
    const removeLinked = deletesLinkedRecords();
    const olderThan = jobAuthorized ? currentCutoff(effectiveRetentionDays(historyPlan(project, now), project.retentionDays), requested, now) : requested;
    if (olderThan === null) return { deleted: 0, hasMore: false, linked: {}, linkedDeleted: removeLinked };

    // Each table is read oldest-first through an index on its age field and bounded by the cutoff, so a full
    // page of newer records can never hide older ones. Records are still re-checked individually before deletion.
    const BATCH = 500;
    const cutoffIso = new Date(olderThan).toISOString();
    let deleted = 0;
    let hasMore = false;

    // Keeps that ran out are cleared first, which moves their runs back into the range below. Fewer at a time when what
    // belongs to the runs goes too, because the reads for both count toward one limit.
    const lapsedBatch = removeLinked ? 100 : BATCH;
    const lapsed = await ctx.db.query("keptRuns").withIndex("by_projectId_and_keepUntil", (q) => q.eq("projectId", projectId).lte("keepUntil", now)).take(lapsedBatch);
    for (const row of lapsed) {
      const run = await ctx.db.query("agentRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", row.runId)).unique();
      if (run && run.keepUntil !== undefined && run.keepUntil <= now) await ctx.db.patch(run._id, { keepUntil: undefined });
      await ctx.db.delete(row._id);
    }
    hasMore ||= lapsed.length === lapsedBatch;

    // Old saved copies go whatever the switch says. They are made again from the stored steps when someone opens the run.
    // Their size counts toward what the rest of this call may read.
    const total = { rows: 0, bytes: 0 };
    let copies = 0;
    for await (const copy of ctx.db.query("runSpanCache").withIndex("by_projectId_and_updatedAt", (q) => q.eq("projectId", projectId).lt("updatedAt", olderThan))) {
      await ctx.db.delete(copy._id);
      deleted++;
      total.bytes += sizeOf(copy);
      if (++copies === BATCH || total.bytes >= COPY_BYTES_PER_CALL) {
        hasMore = true;
        break;
      }
    }

    // Only runs nobody keeps are read: the index range starts at keepUntil = undefined, so kept runs are never
    // loaded here. Runs without createdAt sort first in it and are judged by startedAt.
    const runs = await ctx.db
      .query("agentRuns")
      .withIndex("by_projectId_keepUntil_createdAt", (q) => q.eq("projectId", projectId).eq("keepUntil", undefined).lt("createdAt", cutoffIso))
      .take(BATCH);
    // With the switch on, what belongs to a run goes in the same transaction, so nothing is left without its run. With
    // it off only the run goes, and the next day's sweep counts what it left behind.
    const linked: LinkedCounts = {};
    let runsDeleted = 0;
    let runsHandled = 0;
    let stoppedEarly = false;
    for (const run of runs) {
      const timestamp = Date.parse(run.createdAt ?? run.startedAt);
      if (!Number.isFinite(timestamp) || timestamp >= olderThan) continue;
      if (removeLinked && (runsHandled >= RUNS_PER_CALL || spent(total))) {
        stoppedEarly = true;
        break;
      }
      runsHandled++;
      // The list of kept runs decides. A run that lost its own mark gets it back, which also takes it out of this range.
      const keep = await ctx.db.query("keptRuns").withIndex("by_projectId_and_runId", (q) => q.eq("projectId", projectId).eq("runId", run.runId)).first();
      if (keep && keep.keepUntil > now) {
        await ctx.db.patch(run._id, { keepUntil: keep.keepUntil });
        continue;
      }
      // More records than one call takes: the run stays until the next round has cleared the rest.
      if (removeLinked && !(await clearLinkedToRun(ctx, projectId, run.runId, total, linked))) {
        stoppedEarly = true;
        break;
      }
      await ctx.db.delete(run._id);
      runsDeleted++;
    }
    deleted += runsDeleted;
    // Only ask for another round when this one made progress, so undeletable leftovers cannot loop forever.
    hasMore ||= stoppedEarly || (runs.length === BATCH && runsHandled > 0);

    const sessions = await ctx.db.query("sessions").withIndex("by_projectId_and_lastSeenAt", (q) => q.eq("projectId", projectId).lt("lastSeenAt", cutoffIso)).take(BATCH);
    let sessionsDeleted = 0;
    for (const session of sessions) {
      if (Date.parse(session.lastSeenAt) < olderThan) {
        await ctx.db.delete(session._id);
        sessionsDeleted++;
      }
    }
    deleted += sessionsDeleted;
    hasMore ||= sessions.length === BATCH && sessionsDeleted > 0;

    return { deleted, hasMore, linked, linkedDeleted: removeLinked };
  },
});

/**
 * One page of one table's records that are past the cutoff while their run is already gone, for the daily job only.
 * The job repeats it with the returned cursor until that is null. Starting over is safe: what was removed is gone and the rest is judged again.
 */
export const sweepLinkedRecords = mutation({
  args: { projectId: v.id("projects"), olderThan: v.number(), jobSecret: v.string(), table: v.union(...SWEPT_TABLES.map((name) => v.literal(name))), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { projectId, olderThan, jobSecret, table, cursor }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const now = Date.now();
    const project = await ctx.db.get(projectId);
    const cutoff = project && currentCutoff(effectiveRetentionDays(historyPlan(project, now), project.retentionDays), olderThan, now);
    if (cutoff === null) return { found: 0, continueCursor: null };
    return await sweepOldRows(ctx, projectId, table, olderThan, cutoff, cursor, deletesLinkedRecords(), now);
  },
});

const EXPERIMENTS_PER_ROUND = 20;
const RESULTS_PER_ROUND = 500;

/**
 * Deletes a project's experiments created before the cutoff, with their results, for the daily job only.
 * Results go first, so an experiment is never removed while rows still point at it; a suite that used a removed
 * experiment as its baseline simply has no baseline afterwards. Each call is bounded; hasMore asks for another.
 */
export const purgeExperiments = mutation({
  args: { projectId: v.id("projects"), olderThan: v.number(), jobSecret: v.string() },
  handler: async (ctx, { projectId, olderThan: requested, jobSecret }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const now = Date.now();
    const project = await ctx.db.get(projectId);
    const olderThan = project && currentCutoff(effectiveExperimentRetentionDays(historyPlan(project, now), project.experimentRetentionDays), requested, now);
    if (olderThan === null) return { deleted: 0, hasMore: false };
    const old = await ctx.db
      .query("experiments")
      .withIndex("by_projectId_and_createdAt", (q) => q.eq("projectId", projectId).lt("createdAt", olderThan))
      .take(EXPERIMENTS_PER_ROUND);
    if (old.length === 0) return { deleted: 0, hasMore: false };
    const suites = await ctx.db.query("evaluationSuites").withIndex("by_projectId", (q) => q.eq("projectId", projectId)).take(500);
    let deleted = 0;
    let budget = RESULTS_PER_ROUND;
    for (const experiment of old) {
      const results = await ctx.db.query("experimentResults").withIndex("by_experimentId", (q) => q.eq("experimentId", experiment._id)).take(budget + 1);
      for (const result of results.slice(0, budget)) await ctx.db.delete(result._id);
      deleted += Math.min(results.length, budget);
      // Out of budget with results left: stop here and finish this experiment next round.
      if (results.length > budget) return { deleted, hasMore: true };
      budget -= results.length;
      for (const suite of suites) {
        if (suite.baselineExperimentId === experiment._id) await ctx.db.patch(suite._id, { baselineExperimentId: undefined });
      }
      await ctx.db.delete(experiment._id);
      deleted++;
    }
    return { deleted, hasMore: old.length === EXPERIMENTS_PER_ROUND };
  },
});

/** Projects deleted in the last month, oldest first, finished or not. For the daily job only. */
export const listProjectDeletions = query({
  args: { jobSecret: v.string(), cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { jobSecret, cursor }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const page = await ctx.db.query("projectDeletions").paginate({ numItems: 100, cursor });
    return { deletions: page.page, continueCursor: page.isDone ? null : page.continueCursor };
  },
});

/** Whether an account or a project is on this plan now. An old plan of a deleted project can become the account's plan later. */
export const isPlanInUse = query({
  args: { jobSecret: v.string(), stripeSubscriptionId: v.string() },
  handler: async (ctx, { jobSecret, stripeSubscriptionId }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const account = await ctx.db.query("billingAccounts").withIndex("by_stripeSubscriptionId", (q) => q.eq("stripeSubscriptionId", stripeSubscriptionId)).first();
    return account !== null || (await ctx.db.query("projects").withIndex("by_stripeSubscriptionId", (q) => q.eq("stripeSubscriptionId", stripeSubscriptionId)).first()) !== null;
  },
});

/**
 * Marks a project deletion as finished once its traces and subscriptions are dealt with, or forgets one that was finished
 * long ago. While records of the project are left here, it clears them again instead and answers settled: false.
 */
export const settleProjectDeletion = mutation({
  args: { jobSecret: v.string(), deletionId: v.id("projectDeletions"), forget: v.boolean() },
  handler: async (ctx, { jobSecret, deletionId, forget }) => {
    if (!isJobAuthorized(jobSecret)) throw new Error("Retention job unauthorized");
    const deletion = await ctx.db.get(deletionId);
    if (!deletion) return { settled: true };
    if (forget) await ctx.db.delete(deletionId);
    else {
      const projectId = ctx.db.normalizeId("projects", deletion.deletedProjectId);
      if (projectId && (await hasProjectRows(ctx, projectId))) {
        await ctx.scheduler.runAfter(0, internal.projectData.purgeBatch, { projectId });
        return { settled: false };
      }
      await ctx.db.patch(deletionId, { finishedAt: Date.now() });
    }
    return { settled: true };
  },
});
