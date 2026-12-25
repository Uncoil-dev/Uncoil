import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { finishProjectDeletions } from "@/lib/finish-project-deletions";
import { MAX_KEPT_RUNS, effectiveExperimentRetentionDays, effectiveRetentionDays, groupProjectsByRetention } from "@/lib/retention";
import { purgeExpiredAnalytics } from "@/lib/tinybird";

const DAY_MS = 24 * 60 * 60 * 1000;
/** One round removes up to 500 runs, or with what belongs to them up to 200, fewer when they hold a lot. */
const MAX_ROUNDS_PER_PROJECT = 200;
/** Most pages of old records read per table and project in one day; the next day starts again from the oldest. */
const MAX_SWEEP_PAGES = 1000;
/** Tables with records that belong to a run, named here so the count reads the same every day. */
const SWEPT_TABLES = ["alerts", "evaluationResults", "evaluationJobs", "scores", "annotations", "traceSummaries"] as const;
/** Above every plan's cap. A project keeping more than this (say after a downgrade) is left out of the analytics delete. */
export const MAX_KEPT_PER_PROJECT = MAX_KEPT_RUNS;
/** Projects in one analytics delete. Their settings are read again in one call right before it. */
const MAX_PROJECTS_PER_DELETE = 200;
/** Most kept runs named in one analytics delete, so the statement stays a few MiB at most. */
const MAX_KEPT_PER_DELETE = 10_000;

type Project = { projectId: string; planTier?: string; retentionDays?: number; experimentRetentionDays?: number; hasKeptRuns?: boolean };
type Convex = ReturnType<typeof getConvexClient>;

/** Runs one batch, waiting and trying again when Convex says the job reads or writes too much per second. A refused batch changed nothing. */
async function paced<T>(batch: () => Promise<T>): Promise<T> {
  for (let wait = 1000; ; wait *= 2) {
    try {
      return await batch();
    } catch (error) {
      if (wait > 8000 || !/TooMany(Writes|Reads)\b/.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** Every run id the project keeps, or null when there are more than MAX_KEPT_PER_PROJECT. */
async function keptRunIds(convex: Convex, jobSecret: string, projectId: string): Promise<string[] | null> {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const page: { runIds: string[]; continueCursor: string | null } = await convex.query(api.retention.listKeptRunIds, { jobSecret, projectId: projectId as Id<"projects">, cursor });
    ids.push(...page.runIds);
    if (ids.length > MAX_KEPT_PER_PROJECT) return null;
    cursor = page.continueCursor;
  } while (cursor);
  return ids;
}

/** These projects as they are now, without those whose window is longer than `days`. Someone may have upgraded or chosen a longer window since the job listed them. */
async function stillExpiring(convex: Convex, jobSecret: string, projectIds: string[], days: number): Promise<Project[]> {
  const current: Project[] = await convex.query(api.retention.currentRetentionSettings, { jobSecret, projectIds: projectIds as Id<"projects">[] });
  return current.filter((project) => (effectiveRetentionDays(project.planTier, project.retentionDays) ?? Infinity) <= days);
}

/**
 * Daily clean-up: removes data older than each project's plan allows from ClickHouse (spans, scores)
 * and from the Convex run summaries, sessions and span caches that mirror it. Kept runs are left alone in both.
 * Alerts, AI check results and AI summaries go with their run. Until the switch on the Convex deployment is on, they are
 * only counted: `linked` in the result says how many of each there are and `linkedDeleted` whether they were removed.
 * A failure for one project or group is logged and the job moves on, so one tenant cannot stop the purge for all;
 * the job then throws at the end so the failure is not silent.
 */
export async function runRetention(jobSecret: string, now = Date.now()) {
  const convex = getConvexClient();
  const projects: Project[] = [];
  let cursor: string | null = null;
  do {
    const page: { projects: typeof projects; continueCursor: string | null } = await convex.query(api.retention.listProjectsForRetention, { jobSecret, cursor });
    projects.push(...page.projects);
    cursor = page.continueCursor;
  } while (cursor);

  let errors = 0;
  // Deletions people asked for come before the clean-up, which can take long enough for the job to be cut off.
  try {
    errors += await finishProjectDeletions(convex, jobSecret, now);
  } catch (error) {
    errors++;
    console.error("Could not list unfinished project deletions", { error });
  }

  // Analytics before records: one delete per retention length, covering every project on it and naming the runs they keep.
  const groups = groupProjectsByRetention(projects);
  for (const [days, listed] of groups) {
    for (let i = 0; i < listed.length; i += MAX_PROJECTS_PER_DELETE) {
      const batch = listed.slice(i, i + MAX_PROJECTS_PER_DELETE);
      let expiring: Project[];
      try {
        expiring = await stillExpiring(convex, jobSecret, batch, days);
      } catch (error) {
        // Deleted steps cannot be brought back, so without current settings nothing is deleted for these projects today.
        errors++;
        console.error("Could not read current retention settings", { days, projects: batch.length, error });
        continue;
      }
      // The kept runs are read last, so a run someone keeps while the job is busy still counts.
      const keptByProject = await Promise.all(expiring.map(async ({ projectId, hasKeptRuns }) => {
        try {
          return hasKeptRuns ? await keptRunIds(convex, jobSecret, projectId) : [];
        } catch (error) {
          console.error("Could not list kept runs", { projectId, error });
          return null;
        }
      }));
      let chunk: string[] = [];
      let kept: { projectId: string; runId: string }[] = [];
      const flush = async () => {
        try {
          await purgeExpiredAnalytics(chunk, days, kept);
        } catch (error) {
          errors++;
          console.error("Retention analytics delete failed", { days, projects: chunk.length, error });
        }
        chunk = [];
        kept = [];
      };
      for (const [index, { projectId }] of expiring.entries()) {
        const runIds = keptByProject[index];
        // Fail closed: when the kept list is unknown or too long, this project's analytics are not deleted today.
        if (runIds === null) { errors++; continue; }
        if (kept.length + runIds.length > MAX_KEPT_PER_DELETE && chunk.length) await flush();
        chunk.push(projectId);
        kept.push(...runIds.map((runId) => ({ projectId, runId })));
      }
      if (chunk.length) await flush();
    }
  }

  let deleted = 0;
  let hasMore = false;
  const linked: Record<string, number> = {};
  let linkedDeleted = false;
  const expiring = projects.flatMap((project) => {
    const days = effectiveRetentionDays(project.planTier, project.retentionDays);
    return days === null ? [] : [{ project, days, mine: {} as Record<string, number> }];
  });
  const count = (mine: Record<string, number>, table: string, rows: number) => { if (rows) { mine[table] = (mine[table] ?? 0) + rows; linked[table] = (linked[table] ?? 0) + rows; } };
  for (const { project, days, mine } of expiring) {
    try {
      for (let round = 0; round < MAX_ROUNDS_PER_PROJECT; round++) {
        const result: { deleted: number; hasMore: boolean; linked: Record<string, number>; linkedDeleted: boolean } = await paced(() => convex.mutation(api.retention.purgeProjectData, {
          projectId: project.projectId as Id<"projects">,
          olderThan: now - days * DAY_MS,
          jobSecret,
        }));
        deleted += result.deleted;
        for (const [table, rows] of Object.entries(result.linked)) count(mine, table, rows);
        linkedDeleted = result.linkedDeleted;
        if (!result.hasMore) break;
        if (round === MAX_ROUNDS_PER_PROJECT - 1) hasMore = true;
      }
    } catch (error) {
      errors++;
      console.error("Retention purge failed", { projectId: project.projectId, error });
    }
  }
  // Experiments are kept unless a project chose a window for them.
  for (const project of projects) {
    const days = effectiveExperimentRetentionDays(project.planTier, project.experimentRetentionDays);
    if (days === null) continue;
    try {
      for (let round = 0; round < MAX_ROUNDS_PER_PROJECT; round++) {
        const result: { deleted: number; hasMore: boolean } = await convex.mutation(api.retention.purgeExperiments, {
          projectId: project.projectId as Id<"projects">,
          olderThan: now - days * DAY_MS,
          jobSecret,
        });
        deleted += result.deleted;
        if (!result.hasMore) break;
        if (round === MAX_ROUNDS_PER_PROJECT - 1) hasMore = true;
      }
    } catch (error) {
      errors++;
      console.error("Experiment retention purge failed", { projectId: project.projectId, error });
    }
  }
  // Records whose run is gone come last: going through them can take long, and no project's own clean-up should wait for it.
  for (const { project, days, mine } of expiring) {
    for (const table of SWEPT_TABLES) {
      try {
        let cursor: string | null = null;
        let pages = 0;
        do {
          const page: { found: number; continueCursor: string | null } = await paced(() => convex.mutation(api.retention.sweepLinkedRecords, {
            projectId: project.projectId as Id<"projects">, olderThan: now - days * DAY_MS, jobSecret, table, cursor,
          }));
          count(mine, table, page.found);
          cursor = page.continueCursor;
        } while (cursor && ++pages < MAX_SWEEP_PAGES);
        if (cursor) hasMore = true;
      } catch (error) {
        errors++;
        console.error("Retention sweep failed", { projectId: project.projectId, table, error });
      }
    }
    // Numbers only, never text, so the first days can be read before the switch is turned on.
    if (Object.keys(mine).length) console.info("Retention linked records", { projectId: project.projectId, days, deleted: linkedDeleted, ...mine });
  }
  // Everything else has run by now; failing at the end still lets the scheduler see and retry the job.
  if (errors) throw new Error(`Retention finished with ${errors} failed step${errors === 1 ? "" : "s"}`);
  return { projects: projects.length, analyticsGroups: groups.size, deleted, hasMore, linked, linkedDeleted };
}
