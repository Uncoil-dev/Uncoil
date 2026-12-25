import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { getConvexClient } from "@/lib/convex";
import { finishProjectDeletions } from "@/lib/finish-project-deletions";
import { MAX_KEPT_RUNS, effectiveExperimentRetentionDays, effectiveRetentionDays, groupProjectsByRetention } from "@/lib/retention";
import { purgeExpiredAnalytics } from "@/lib/tinybird";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ROUNDS_PER_PROJECT = 20;
/** Above every plan's cap. A project keeping more than this (say after a downgrade) is left out of the analytics delete. */
export const MAX_KEPT_PER_PROJECT = MAX_KEPT_RUNS;
/** Projects in one analytics delete. Their settings are read again in one call right before it. */
const MAX_PROJECTS_PER_DELETE = 200;
/** Most kept runs named in one analytics delete, so the statement stays a few MiB at most. */
const MAX_KEPT_PER_DELETE = 10_000;

type Project = { projectId: string; planTier?: string; retentionDays?: number; experimentRetentionDays?: number; hasKeptRuns?: boolean };
type Convex = ReturnType<typeof getConvexClient>;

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

  // Analytics first: one delete per retention length, covering every project on it and naming the runs they keep.
  let errors = 0;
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
  for (const project of projects) {
    const days = effectiveRetentionDays(project.planTier, project.retentionDays);
    if (days === null) continue;
    try {
      for (let round = 0; round < MAX_ROUNDS_PER_PROJECT; round++) {
        const result: { deleted: number; hasMore: boolean } = await convex.mutation(api.retention.purgeProjectData, {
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
  try {
    errors += await finishProjectDeletions(convex, jobSecret, now);
  } catch (error) {
    errors++;
    console.error("Could not list unfinished project deletions", { error });
  }
  // Everything else has run by now; failing at the end still lets the scheduler see and retry the job.
  if (errors) throw new Error(`Retention finished with ${errors} failed step${errors === 1 ? "" : "s"}`);
  return { projects: projects.length, analyticsGroups: groups.size, deleted, hasMore };
}
