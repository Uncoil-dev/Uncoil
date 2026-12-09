import { ERROR_GROUP_ID, IS_ERROR, sqlString, tinybirdRows } from "./tinybird";

/** Fewer runs than this after the fix are too few to call it. */
export const MIN_RUNS_AFTER = 20;
/** The "before" window is as long as the time since the fix, up to this many days. */
const MAX_BEFORE_DAYS = 30;

export type FixCounts = { runsBefore: number; failedBefore: number; runsAfter: number; failedAfter: number };
export type FixStatus = "fixed" | "better" | "still_failing" | "too_early";
export type FixCheck = FixCounts & {
  groupId: string;
  since: string;
  status: FixStatus;
  /** Newest run that still failed this way after the fix. */
  lastFailedRunId: string | null;
  lastFailedAt: string | null;
};

/**
 * Compares how often a failure happened before and after a fix. "fixed": enough runs since and none failed this way.
 * "better": it still happens, at under half the earlier rate. "still_failing": anything else with enough runs.
 */
export function fixStatus({ runsBefore, failedBefore, runsAfter, failedAfter }: FixCounts): FixStatus {
  if (failedAfter > 0 && runsBefore > 0 && failedAfter / runsAfter >= failedBefore / runsBefore / 2) return "still_failing";
  if (runsAfter < MIN_RUNS_AFTER) return "too_early";
  return failedAfter === 0 ? "fixed" : failedBefore > 0 ? "better" : "still_failing";
}

const GROUP_ID = /^[0-9a-f]{1,32}$/;
const seconds = (ms: number) => Math.floor(ms / 1000);
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const iso = (value: string) => new Date(`${value.replace(" ", "T")}Z`).toISOString();

/** Error group of a run's first failing step, or null when the run has none. */
export async function errorGroupOfRun(projectId: string, runId: string) {
  const [row] = await tinybirdRows<{ id: string }>(`
    SELECT ${ERROR_GROUP_ID} AS id FROM spans
    WHERE projectId = '${sqlString(projectId)}' AND runId = '${sqlString(runId)}' AND ${IS_ERROR}
    ORDER BY createdAt, spanId LIMIT 1`);
  return row?.id ?? null;
}

/** When a release was first seen in the project's runs (ms), or null if it never was. */
export async function releaseFirstSeen(projectId: string, release: string) {
  const [row] = await tinybirdRows<{ first: string; n: number }>(`
    SELECT min(createdAt) AS first, count() AS n FROM spans
    WHERE projectId = '${sqlString(projectId)}' AND release = '${sqlString(release)}'`);
  return row && num(row.n) > 0 ? Date.parse(iso(row.first)) : null;
}

/**
 * Runs that failed with one error group, and all runs, since a fix versus an equally long stretch before it
 * (capped at 30 days). A run counts as failed this way when any of its steps has that error group.
 */
export async function checkFix(projectId: string, groupId: string, sinceMs: number, nowMs = Date.now()): Promise<FixCheck> {
  if (!GROUP_ID.test(groupId)) throw new Error("Invalid error group id");
  const span = Math.min(Math.max(nowMs - sinceMs, 0), MAX_BEFORE_DAYS * 86_400_000);
  const since = seconds(sinceMs);
  const matches = `(${IS_ERROR} AND ${ERROR_GROUP_ID} = '${groupId}')`;
  const [row] = await tinybirdRows<Record<string, string | number>>(`
    SELECT
      uniqExactIf(runId, createdAt < toDateTime(${since})) AS runsBefore,
      uniqExactIf(runId, createdAt < toDateTime(${since}) AND ${matches}) AS failedBefore,
      uniqExactIf(runId, createdAt >= toDateTime(${since})) AS runsAfter,
      uniqExactIf(runId, createdAt >= toDateTime(${since}) AND ${matches}) AS failedAfter,
      argMaxIf(runId, createdAt, createdAt >= toDateTime(${since}) AND ${matches}) AS lastFailedRunId,
      maxIf(createdAt, createdAt >= toDateTime(${since}) AND ${matches}) AS lastFailedAt
    FROM spans
    WHERE projectId = '${sqlString(projectId)}'
      AND createdAt >= toDateTime(${seconds(sinceMs - span)}) AND createdAt <= toDateTime(${Math.ceil(nowMs / 1000)})`);
  const counts = { runsBefore: num(row?.runsBefore), failedBefore: num(row?.failedBefore), runsAfter: num(row?.runsAfter), failedAfter: num(row?.failedAfter) };
  const failedSince = counts.failedAfter > 0 && row?.lastFailedRunId;
  return {
    groupId, since: new Date(sinceMs).toISOString(), ...counts, status: fixStatus(counts),
    lastFailedRunId: failedSince ? String(row.lastFailedRunId) : null,
    lastFailedAt: failedSince ? iso(String(row.lastFailedAt)) : null,
  };
}
