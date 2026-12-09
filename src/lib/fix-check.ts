import { MAX_RESOLVED_IN_QUERY, unresolvedGroupCondition } from "./error-group-resolution";
import { ERROR_GROUP_ID, IS_ERROR, sqlString, tinybirdRows } from "./tinybird";

/** Fewer runs than this after the fix are too few to call it. */
export const MIN_RUNS_AFTER = 20;
/** The "before" window is as long as the time since the fix, up to this many days; the "after" window is not capped. */
const MAX_BEFORE_DAYS = 30;
/** A check can start at most this many days back, so one call never scans a project's whole history. */
export const MAX_SINCE_DAYS = 90;

export type FixCounts = { runsBefore: number; failedBefore: number; runsAfter: number; failedAfter: number };
export type FixStatus = "fixed" | "better" | "still_failing" | "too_early" | "no_baseline";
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
 * "better": it still happens, at under half the earlier rate. "still_failing": anything else with enough runs, or two or
 * more failures at the earlier rate or worse. "no_baseline": it never failed this way before the fix and has not since,
 * so there is nothing to compare.
 */
export function fixStatus({ runsBefore, failedBefore, runsAfter, failedAfter }: FixCounts): FixStatus {
  if (failedBefore === 0) return failedAfter > 0 ? "still_failing" : "no_baseline";
  if (failedAfter >= 2 && failedAfter / runsAfter >= failedBefore / runsBefore / 2) return "still_failing";
  if (runsAfter < MIN_RUNS_AFTER) return "too_early";
  return failedAfter === 0 ? "fixed" : failedAfter / runsAfter < failedBefore / runsBefore / 2 ? "better" : "still_failing";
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

/** When a release was first seen in the project's runs in the last 90 days (ms), or null if it was not. */
export async function releaseFirstSeen(projectId: string, release: string) {
  const [row] = await tinybirdRows<{ first: string; n: number }>(`
    SELECT min(createdAt) AS first, count() AS n FROM spans
    WHERE projectId = '${sqlString(projectId)}' AND release = '${sqlString(release)}'
      AND createdAt >= now() - INTERVAL ${MAX_SINCE_DAYS} DAY`);
  return row && num(row.n) > 0 ? Date.parse(iso(row.first)) : null;
}

/**
 * Runs that failed with one error group, and all runs, since a fix versus the same length of time before it
 * (capped at 30 days). A run belongs to the side its first step falls on, and counts as failed this way when any of
 * its steps has that error group.
 */
export async function checkFix(projectId: string, groupId: string, sinceMs: number, nowMs = Date.now()): Promise<FixCheck> {
  if (!GROUP_ID.test(groupId)) throw new Error("Invalid error group id");
  if (!Number.isFinite(sinceMs) || !Number.isFinite(nowMs)) throw new Error("Invalid fix time");
  const span = Math.min(Math.max(nowMs - sinceMs, 0), MAX_BEFORE_DAYS * 86_400_000);
  const since = seconds(sinceMs);
  const matches = `(${IS_ERROR} AND ${ERROR_GROUP_ID} = '${groupId}')`;
  const after = `start >= toDateTime(${since})`;
  const [row] = await tinybirdRows<Record<string, string | number>>(`
    SELECT
      countIf(NOT ${after}) AS runsBefore, countIf(NOT ${after} AND failed) AS failedBefore,
      countIf(${after}) AS runsAfter, countIf(${after} AND failed) AS failedAfter,
      argMaxIf(runId, (lastFail, runId), ${after} AND failed) AS lastFailedRunId,
      maxIf(lastFail, ${after} AND failed) AS lastFailedAt
    FROM (
      SELECT runId, min(createdAt) AS start, countIf(${matches}) > 0 AS failed, maxIf(createdAt, ${matches}) AS lastFail
      FROM spans
      WHERE projectId = '${sqlString(projectId)}'
        AND createdAt >= toDateTime(${seconds(sinceMs - span)}) AND createdAt <= toDateTime(${Math.ceil(nowMs / 1000)})
      GROUP BY runId
    )`);
  const counts = { runsBefore: num(row?.runsBefore), failedBefore: num(row?.failedBefore), runsAfter: num(row?.runsAfter), failedAfter: num(row?.failedAfter) };
  const failedSince = counts.failedAfter > 0 && row?.lastFailedRunId;
  return {
    groupId, since: new Date(sinceMs).toISOString(), ...counts, status: fixStatus(counts),
    lastFailedRunId: failedSince ? String(row.lastFailedRunId) : null,
    lastFailedAt: failedSince ? iso(String(row.lastFailedAt)) : null,
  };
}

const DURATION = /^(\d{1,4})\s*(m|h|d)$/i;
const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/** A `since` value as ms: "90m", "2h" and "7d" count back from now, a date or ISO time is read as UTC unless it names an offset. Anything else (a release name) is null. */
export function parseSince(value: string, nowMs = Date.now()) {
  const text = value.trim();
  const duration = DURATION.exec(text);
  if (duration) return nowMs - Number(duration[1]) * UNIT_MS[duration[2].toLowerCase() as keyof typeof UNIT_MS];
  if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return null;
  const ms = Date.parse(/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text) ? `${text}Z` : text);
  return Number.isFinite(ms) && ms <= nowMs ? ms : null;
}

export type FixCheckTarget = { runId?: string; group?: string; since?: string };

/**
 * Runs a fix check for a failed run or an error group. Without `since`, it starts at the newest fix note saved for
 * the run's failure, which `fixSavedAt` looks up. Returns an error with an HTTP status for anything that cannot be checked.
 */
export async function fixCheckFor(projectId: string, { runId, group, since }: FixCheckTarget, fixSavedAt: (runId: string) => Promise<number | null>): Promise<{ check: FixCheck } | { error: string; status: number }> {
  const groupId = group?.toLowerCase() ?? (runId ? await errorGroupOfRun(projectId, runId) : null);
  if (!groupId) return { status: 404, error: "That run has no failed step, so there is no failure to check." };
  if (!GROUP_ID.test(groupId)) return { status: 400, error: "Invalid error group id." };
  let sinceMs: number | null;
  if (since) {
    sinceMs = parseSince(since) ?? (await releaseFirstSeen(projectId, since));
    if (sinceMs === null) return { status: 404, error: `No runs from release "${since}" were found. Use a release name, a date, or a time like 2h or 7d.` };
  } else {
    if (!runId) return { status: 400, error: "With an error group, also send since (2h, 7d, a date, or a release name)." };
    sinceMs = await fixSavedAt(runId);
    if (sinceMs === null) return { status: 404, error: "No fix is saved for this failure yet. Save one with `uncoil fix`, or send since." };
  }
  if (sinceMs < Date.now() - MAX_SINCE_DAYS * 86_400_000) return { status: 400, error: `since can be at most ${MAX_SINCE_DAYS} days ago.` };
  return { check: await checkFix(projectId, groupId, sinceMs) };
}

/** Most resolved groups per trace list that get a check, to bound the extra queries. */
export const MAX_LIST_CHECKS = 5;
const LIST_CHECK_TTL_MS = 60_000;
const listCheckCache = new Map<string, { at: number; check: FixCheck }>();

/**
 * Adds a fix check, counted from the resolve time, to the first few resolved or came-back error groups. Groups resolved
 * more than 90 days ago are skipped, results are reused for a minute (the list refreshes often), and a failed check
 * leaves that group without one so the list still loads.
 */
export async function withFixChecks<T extends { id: string; resolved: boolean; cameBack: boolean }>(
  projectId: string, groups: T[], resolvedAt: Record<string, number>,
  { now = Date.now(), check = checkFix, onError }: { now?: number; check?: typeof checkFix; onError?: (error: unknown) => unknown } = {},
): Promise<Array<T & { fixCheck?: FixCheck }>> {
  const oldest = now - MAX_SINCE_DAYS * 86_400_000;
  const picked = new Set(groups.filter((group) => (group.resolved || group.cameBack) && resolvedAt[group.id] >= oldest).slice(0, MAX_LIST_CHECKS).map((group) => group.id));
  return Promise.all(groups.map(async (group) => {
    if (!picked.has(group.id)) return group;
    const key = `${projectId}:${group.id}:${resolvedAt[group.id]}`;
    const cached = listCheckCache.get(key);
    if (cached && now - cached.at < LIST_CHECK_TTL_MS) return { ...group, fixCheck: cached.check };
    try {
      const fixCheck = await check(projectId, group.id, resolvedAt[group.id], now);
      if (listCheckCache.size > 1000) listCheckCache.clear();
      listCheckCache.set(key, { at: now, check: fixCheck });
      return { ...group, fixCheck };
    } catch (error) {
      await onError?.(error);
      return group;
    }
  }));
}

/** The came-back check only searches this far back, so a pass every few minutes stays cheap. */
export const CAME_BACK_LOOKBACK_MS = 2 * 86_400_000;
export type CameBack = { id: string; runId: string; seenAt: number; error: string };

/**
 * Resolved groups (resolve time in ms by group id) that failed again after their resolve time, each with the newest
 * run that hit it and a short error text. Only errors from the last two days are searched.
 */
export async function cameBackGroups(projectId: string, resolvedAt: Record<string, number>, now = Date.now()): Promise<CameBack[]> {
  const watched = Object.fromEntries(Object.entries(resolvedAt).filter(([id]) => GROUP_ID.test(id)).slice(0, MAX_RESOLVED_IN_QUERY));
  const condition = unresolvedGroupCondition(watched, "id", "max(createdAt)");
  if (!condition) return [];
  const from = Math.max(Math.min(...Object.values(watched)), now - CAME_BACK_LOOKBACK_MS);
  const rows = await tinybirdRows<{ id: string; tool: string; errorType: string; sample: string; runId: string; lastSeen: string }>(`
    SELECT ${ERROR_GROUP_ID} AS id, if(toolName != '', toolName, modelId) AS tool, errorType,
      substring(argMax(errorMessage, createdAt), 1, 200) AS sample, argMax(runId, createdAt) AS runId, max(createdAt) AS lastSeen
    FROM spans
    WHERE projectId = '${sqlString(projectId)}' AND ${IS_ERROR} AND createdAt > toDateTime(${seconds(from)})
      AND ${ERROR_GROUP_ID} IN (${Object.keys(watched).map((id) => `'${id}'`).join(",")})
    GROUP BY id, tool, errorType
    HAVING ${condition}`);
  return rows.map((row) => ({
    id: row.id, runId: row.runId, seenAt: Date.parse(iso(row.lastSeen)),
    error: [row.tool, row.errorType, row.sample].filter(Boolean).join(" · "),
  }));
}
