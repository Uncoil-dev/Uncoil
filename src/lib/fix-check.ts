import { MAX_RESOLVED_IN_QUERY, unresolvedGroupCondition } from "./error-group-resolution";
import { reportHandledError } from "./crash-report";
import { endingFailure } from "./ending-failure";
import { stillEmptyStep, type EmptyStep } from "./fix-cause";
import { ERROR_GROUP_ID, errorEnds, getStepsForRun, IS_ERROR, sqlString, tinybirdRows } from "./tinybird";
import { closedEarlierSql, runState, STEP_ORDER } from "./trace-list-sql";

/** Fewer runs than this after the fix are too few to call it. */
export const MIN_RUNS_AFTER = 20;
/**
 * The "before" window is as long as the time since the fix, up to this many days; the "after" window is not capped.
 * When that window holds under MIN_BASELINE_RUNS runs, the whole MAX_BEFORE_DAYS are used instead (see checkFix).
 */
const MAX_BEFORE_DAYS = 30;
/** A check can start at most this many days back, so one call never scans a project's whole history. */
export const MAX_SINCE_DAYS = 90;

/**
 * Runs on each side of the fix, and how many of them hit the error. `recoveredBefore` and `recoveredAfter` count the
 * runs that hit it but got past it, usually because a retry saved them (the same rule as the trace list).
 */
export type FixCounts = {
  runsBefore: number; failedBefore: number; runsAfter: number; failedAfter: number; recoveredBefore?: number; recoveredAfter?: number;
  /** Runs since the fix that started before the first one that failed this way (all of them when none failed). */
  cleanRunsAfter?: number;
  /** Runs from the first one since the fix that failed this way onward. */
  runsSinceReturn?: number;
  /** Runs since the fix that did not fail this way, but where the same step failed with a different error. */
  otherErrorsAfter?: number;
  /** Only when the last 30 days were compared: runs right before the fix, after the last failure. The error had already stayed away that long on its own. */
  quietRunsBefore?: number;
  /** Runs since the fix that hit the error and are still running. They are in none of the other counts until they end. */
  runningAfter?: number;
};
/** The last stretch of the "after" window is checked on its own, so a failure that returned late is not averaged away. */
export const RECENT_HOURS = 24;
/** Fewer failures than this expected after the fix (at the earlier rate) cannot show a fix: a "fixed" would be noise. */
const MIN_EXPECTED_FAILURES = 3;
/** The earlier rate needs at least this many runs and failures to be trusted: 1 failure in 4 runs could be a 5% or a 70% rate. */
export const MIN_BASELINE_RUNS = 20;
export const MIN_BASELINE_FAILURES = 3;
/** With fewer earlier runs than that, clean runs show a fix only when luck would explain them at most this often. */
const MAX_LUCK = 0.05;

const hasSolidBaseline = ({ runsBefore, failedBefore }: Pick<FixCounts, "runsBefore" | "failedBefore">) => runsBefore >= MIN_BASELINE_RUNS && failedBefore >= MIN_BASELINE_FAILURES;

/**
 * Clean runs in a row after a fix that show it worked, or null when no number would: an error seen once or twice may be
 * a rare one. From 20 earlier runs on, the earlier rate must predict 3 failures in them. With fewer, that rate is a
 * guess, so the count is the smallest where, had nothing changed, all failures landing before the fix is at most 5% likely.
 * Both assume failures spread evenly. An error that comes in bursts had already stayed away for `quietRunsBefore` runs
 * without a fix, so it takes twice that many.
 */
export function cleanRunsNeeded(runsBefore: number, failedBefore: number, quietRunsBefore = 0): number | null {
  if (failedBefore < MIN_BASELINE_FAILURES) return null;
  const least = Math.max(MIN_RUNS_AFTER, 2 * quietRunsBefore);
  if (runsBefore >= MIN_BASELINE_RUNS) return Math.max(least, Math.ceil((MIN_EXPECTED_FAILURES * runsBefore) / failedBefore));
  const luck = (clean: number) => Array.from({ length: failedBefore }, (_, i) => (runsBefore - i) / (runsBefore + clean - i)).reduce((all, one) => all * one, 1);
  let clean = least;
  while (luck(clean) > MAX_LUCK) clean++;
  return clean;
}

/** Runs since the fix that can count as clean: a run where the step failed in another way says nothing about this error. */
const cleanRuns = ({ runsAfter, otherErrorsAfter = 0 }: FixCounts) => runsAfter - otherErrorsAfter;

/** How many more clean runs would show the fix worked: 0 when they are in, null when it failed again or more runs cannot show it. */
export function runsNeeded(counts: FixCounts) {
  const needed = counts.failedAfter > 0 ? null : cleanRunsNeeded(counts.runsBefore, counts.failedBefore, counts.quietRunsBefore);
  return needed === null ? null : Math.max(0, needed - cleanRuns(counts));
}

export type FixStatus = "fixed" | "better" | "still_failing" | "too_early" | "no_baseline" | "came_back" | "weak_baseline" | "not_comparable" | "recovered" | "error_gone";
/** Runs that started in the last RECENT_HOURS, how many failed this way, and how many of those a retry saved. */
export type RecentCounts = { runs: number; failed: number; recovered?: number };
import type { FixCohort } from "./fix-cohort";
import { dropCutWords, readableError } from "./readable-error";
export { fixCohortLabel, type FixCohort } from "./fix-cohort";
export type FixCheck = FixCounts & {
  groupId: string;
  /** Missing when the error never happened before the fix, so no cohort was compared. */
  cohort?: FixCohort;
  /** The last day of the "after" window, only when the fix is over two days old. */
  recent?: RecentCounts & { hours: number };
  since: string;
  status: FixStatus;
  /** More clean runs that would show the fix worked: 0 when they are in, null when it failed again or more runs cannot show it. */
  runsNeeded: number | null;
  /** Only when no run since reached the failing step: runs since in the same environment and trace name that did not reach it. */
  runsWithoutStep?: number;
  /** Runs since the fix that failed this way in a setup other than the compared one. Any of them rules out "fixed". */
  failedElsewhere?: number;
  /** Of those, how many a retry saved. */
  recoveredElsewhere?: number;
  /** Only with "error_gone": the tool that still comes back empty, as it did in the runs that failed. */
  emptyStep?: EmptyStep;
  /**
   * The newest run since the fix (in the compared setup) failed this way. An observed fact that does not depend on the
   * verdict: a check can read "better" while this is true.
   */
  latestRunFailed: boolean;
  /** "came_back" because the fix held for a clean stretch and the failure then returned (not only the last day). */
  returned?: boolean;
  /** Newest run that still failed this way after the fix. */
  lastFailedRunId: string | null;
  lastFailedAt: string | null;
};

/**
 * Compares how often a failure happened before and after a fix. "fixed": enough runs since and none failed this way.
 * "better": it still happens, at under half the earlier rate. "still_failing": anything else with enough runs, or two or
 * more failures at the earlier rate or worse. "came_back": the whole window looks fine, but the last day failed at over
 * half the earlier rate. "weak_baseline": the earlier runs are too few, or the error too rare in them, for the runs
 * since to show an improvement (see cleanRunsNeeded). "no_baseline": it never failed this way before
 * the fix and has not since.
 *
 * Order of checks: no_baseline or still_failing when it never failed before; came_back when the fix held for a
 * clean stretch and the failure then returned (see returnedAfterCleanStretch), however the whole window averages;
 * still_failing (2+ failures since at half the earlier rate or more, however few runs, or every run since failed
 * and there were under 20 runs before); too_early (under 20 runs since); still_failing (any failure at half the earlier rate or more; the comparison includes the half rate itself);
 * came_back (2+ failures in the last day at half the earlier rate or more); weak_baseline; then fixed or better. A
 * small baseline therefore never hides a recurrence. It blocks "better", and "fixed" needs enough clean runs.
 *
 * "recovered": the error still happens, but every run that hit it since the fix ended through a retry, and the same
 * rules applied to runs that ended on the error would call it fixed. A retry added as the fix then reads as working
 * instead of "still failing", while a baseline of runs that also recovered gives no such verdict.
 *
 * "error_gone": it would read "fixed", but a tool that came back empty in the runs that failed still does (see
 * stillEmptyStep). The error stopped; whether its cause did takes a look at one of those runs.
 *
 * A run that hit the error since the fix and is still running turns "fixed", "recovered" and "no_baseline" into
 * "too_early": the error did happen again, and only the end of that run says whether it failed.
 */
export function fixStatus(counts: FixCounts, recent?: RecentCounts): FixStatus {
  return waitForRunning(endedStatus(counts, recent), counts.runningAfter);
}

const waitForRunning = (status: FixStatus, runningAfter = 0): FixStatus => (runningAfter && ["fixed", "recovered", "no_baseline"].includes(status) ? "too_early" : status);

/** The status from the runs that have ended. */
function endedStatus(counts: FixCounts, recent?: RecentCounts): FixStatus {
  const status = errorStatus(counts, recent);
  const { failedAfter, recoveredAfter = 0, recoveredBefore = 0 } = counts;
  if (failedAfter === 0 || recoveredAfter < failedAfter || !["better", "still_failing", "came_back"].includes(status)) return status;
  const ended = { ...counts, failedBefore: counts.failedBefore - recoveredBefore, failedAfter: 0, cleanRunsAfter: counts.runsAfter, runsSinceReturn: 0 };
  return errorStatus(ended, recent && { runs: recent.runs, failed: 0 }) === "fixed" ? "recovered" : status;
}

/**
 * The fix held, then the failure returned: the runs from the fix to its first failure since would on their own have
 * read "fixed" (see cleanRunsNeeded), and from that
 * first failure on, 2 or more runs failed at half the earlier rate or more. A slow steady decline has failures from
 * early on, so it never has such a clean start.
 */
export function returnedAfterCleanStretch({ runsBefore, failedBefore, failedAfter, cleanRunsAfter, runsSinceReturn, quietRunsBefore }: FixCounts) {
  if (cleanRunsAfter === undefined || !runsSinceReturn || failedBefore === 0 || failedAfter < 2) return false;
  const rateBefore = failedBefore / runsBefore;
  const needed = cleanRunsNeeded(runsBefore, failedBefore, quietRunsBefore);
  return needed !== null && cleanRunsAfter >= needed && failedAfter / runsSinceReturn >= rateBefore / 2;
}

function errorStatus(counts: FixCounts, recent?: RecentCounts): FixStatus {
  const { runsBefore, failedBefore, runsAfter, failedAfter } = counts;
  if (failedBefore === 0) return failedAfter > 0 ? "still_failing" : "no_baseline";
  if (returnedAfterCleanStretch(counts)) return "came_back";
  const rateBefore = failedBefore / runsBefore;
  if (failedAfter >= 2 && failedAfter / runsAfter >= rateBefore / 2) return "still_failing";
  // Someone with a few runs who sees the first one since the fix fail again should not have to wait for a second.
  if (runsBefore < MIN_BASELINE_RUNS && failedAfter > 0 && failedAfter === runsAfter && !counts.recoveredAfter) return "still_failing";
  if (runsAfter < MIN_RUNS_AFTER) return "too_early";
  if (failedAfter > 0 && failedAfter / runsAfter >= rateBefore / 2) return "still_failing";
  if (recent && recent.failed >= 2 && recent.failed / recent.runs >= rateBefore / 2) return "came_back";
  const needed = cleanRunsNeeded(runsBefore, failedBefore, counts.quietRunsBefore);
  if (needed === null || cleanRuns(counts) < needed) return "weak_baseline";
  if (failedAfter === 0) return "fixed";
  return hasSolidBaseline(counts) ? "better" : "weak_baseline";
}

const GROUP_ID = /^[0-9a-f]{1,32}$/;
const seconds = (ms: number) => Math.floor(ms / 1000);
const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const iso = (value: string) => new Date(`${value.replace(" ", "T")}Z`).toISOString();

/**
 * Error group of the step whose error ended a run, or null when no step failed. It is the step that the run page, the
 * fix prompt and the saved fix note name, so a retry the run got past is not checked in its place. When that step
 * can't be told, it is the first failing step that did not end on the same error as a step inside it.
 */
export async function errorGroupOfRun(projectId: string, runId: string) {
  const run = `projectId = '${sqlString(projectId)}' AND runId = '${sqlString(runId)}'`;
  const ending = endingFailure(await getStepsForRun(runId, projectId))?.step.spanId ?? "";
  const isEnding = `spanId = '${sqlString(ending)}'`;
  const [row] = await tinybirdRows<{ id: string }>(`
    SELECT ${ERROR_GROUP_ID} AS id FROM spans
    WHERE ${run} AND ${IS_ERROR} AND (${isEnding} OR (spanId, errorType, errorMessage) NOT IN (SELECT parentSpanId, errorType, errorMessage FROM spans WHERE ${run} AND ${IS_ERROR}))
    ORDER BY ${isEnding} DESC, ${STEP_ORDER} LIMIT 1`);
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

/** The tool and model of a cohort's operation key (a JSON pair, or "" for a step with neither). */
function operationParts(operation: string) {
  try {
    const [toolName, modelId] = JSON.parse(operation) as [string, string];
    return { toolName: String(toolName ?? ""), modelId: String(modelId ?? "") };
  } catch {
    return { toolName: "", modelId: "" };
  }
}

/**
 * Compares runs before and after a fix. The window before it is as long as the time since, which is minutes for someone
 * who resolves an error right after fixing it, so with under 20 runs there the last 30 days are compared instead. A
 * window with enough runs is kept however rare the error was in it: an older spike must not stand in for the recent rate.
 * One setup is compared, but the same error since the fix in any other setup means it is not gone.
 */
export async function checkFix(projectId: string, groupId: string, sinceMs: number, nowMs = Date.now(), findEmptyStep = stillEmptyStep): Promise<FixCheck> {
  const check = await countRepeats(projectId, groupId, sinceMs, nowMs);
  if (check.status !== "fixed" || !check.cohort?.traceName) return check;
  // quietRunsBefore is only there when the last 30 days were compared.
  const beforeMs = check.quietRunsBefore === undefined ? Math.min(nowMs - sinceMs, MAX_BEFORE_DAYS * 86_400_000) : MAX_BEFORE_DAYS * 86_400_000;
  // The count above stands on its own, so it is still returned when this second look fails.
  const emptyStep = await findEmptyStep(projectId, groupId, sinceMs, nowMs, beforeMs, check.cohort).catch(async (error: unknown) => {
    await reportHandledError("fix check, empty results", error);
    return null;
  });
  return emptyStep ? { ...check, status: "error_gone", emptyStep } : check;
}

/** The check from how often the error itself happened. */
async function countRepeats(projectId: string, groupId: string, sinceMs: number, nowMs: number): Promise<FixCheck> {
  const check = await compareSetup(projectId, groupId, sinceMs, nowMs);
  // Without a setup to compare, every run in the project was counted already.
  if (!check.cohort) return { ...check, failedElsewhere: 0, recoveredElsewhere: 0 };
  const elsewhere = await failuresElsewhere(projectId, groupId, sinceMs, nowMs, check);
  const runningAfter = (check.runningAfter ?? 0) + elsewhere.running;
  if (!elsewhere.runs) return { ...check, runningAfter, status: waitForRunning(check.status, runningAfter), failedElsewhere: 0, recoveredElsewhere: 0 };
  // A retry that saved every one of them reads as in the compared setup: the error still happens, but no run ends on it.
  const saved = elsewhere.recovered === elsewhere.runs;
  const status = saved ? waitForRunning(check.status === "fixed" ? "recovered" : check.status, runningAfter)
    : check.status === "better" || check.status === "came_back" ? check.status : "still_failing";
  const newer = !check.lastFailedAt || elsewhere.at > check.lastFailedAt;
  return {
    ...check, status, runningAfter, failedElsewhere: elsewhere.runs, recoveredElsewhere: elsewhere.recovered,
    runsNeeded: status === "too_early" || status === "weak_baseline" ? check.runsNeeded : null,
    ...(newer && { lastFailedRunId: elsewhere.run, lastFailedAt: elsewhere.at }),
  };
}

/** Runs that started since the fix and failed this way, but not in the compared setup (in any setup when none could be compared). */
async function failuresElsewhere(projectId: string, groupId: string, sinceMs: number, nowMs: number, { cohort, status }: FixCheck) {
  const project = `projectId = '${sqlString(projectId)}'`;
  const matches = `(${IS_ERROR} AND ${ERROR_GROUP_ID} = '${groupId}')`;
  const until = `createdAt <= toDateTime(${Math.ceil(nowMs / 1000)})`;
  const compared = cohort && status !== "not_comparable"
    ? `(environment = '${sqlString(cohort.environment)}' AND traceName = '${sqlString(cohort.traceName)}' AND toolName = '${sqlString(cohort.toolName)}' AND modelId = '${sqlString(cohort.modelId)}')`
    : "0";
  const { running, gotPast } = runState({ nowMs });
  // Reading back past the fix tells a run that started before it from one that started since.
  const [row] = await tinybirdRows<{ runs: number; running: number; recovered: number; run: string; at: string }>(`
    SELECT countIf(NOT pending) AS runs, countIf(pending) AS running, countIf(NOT pending AND saved) AS recovered,
      argMaxIf(runId, (lastFail, runId), NOT pending) AS run, maxIf(lastFail, NOT pending) AS at
    FROM (
      SELECT runId, maxIf(createdAt, ${matches}) AS lastFail, ${gotPast} AS saved, ${running} AS pending
      FROM spans
      WHERE ${project} AND createdAt >= toDateTime(${seconds(sinceMs - MAX_BEFORE_DAYS * 86_400_000)}) AND ${until}
        AND runId IN (SELECT runId FROM spans WHERE ${project} AND createdAt >= toDateTime(${seconds(sinceMs)}) AND ${until} AND ${matches})
      GROUP BY runId
      HAVING min(createdAt) >= toDateTime(${seconds(sinceMs)}) AND countIf(${matches} AND ${compared}) = 0
    )`);
  const runs = num(row?.runs);
  return { runs, running: num(row?.running), recovered: num(row?.recovered), run: runs ? row.run : "", at: runs ? iso(row.at) : "" };
}

/** Compares the one setup, in the same-length window or the last 30 days. */
async function compareSetup(projectId: string, groupId: string, sinceMs: number, nowMs: number): Promise<FixCheck> {
  const maxBefore = MAX_BEFORE_DAYS * 86_400_000;
  const sameLength = Math.min(Math.max(nowMs - sinceMs, 0), maxBefore);
  const { check, runsSameLength } = await checkFixWindow(projectId, groupId, sinceMs, nowMs, sameLength, sameLength);
  if (runsSameLength >= MIN_BASELINE_RUNS || sameLength === maxBefore) return check;
  const wide = await checkFixWindow(projectId, groupId, sinceMs, nowMs, maxBefore, sameLength);
  // The setup that failed earlier ran often enough right before the fix without failing: the error had already stopped.
  return wide.runsSameLength >= MIN_BASELINE_RUNS && check.failedBefore === 0 ? check : wide.check;
}

/**
 * Runs that failed with one error group and comparable runs in the `beforeMs` before a fix and since it, and how many
 * of those earlier runs fall in the last `sameLengthMs` before the fix. A run belongs to the side its first step falls on, and counts as failed this way when any of
 * its steps has that error group.
 */
async function checkFixWindow(projectId: string, groupId: string, sinceMs: number, nowMs: number, beforeMs: number, sameLengthMs: number): Promise<{ check: FixCheck; runsSameLength: number }> {
  if (!GROUP_ID.test(groupId)) throw new Error("Invalid error group id");
  if (!Number.isFinite(sinceMs) || !Number.isFinite(nowMs)) throw new Error("Invalid fix time");
  const since = seconds(sinceMs);
  const matches = `(${IS_ERROR} AND ${ERROR_GROUP_ID} = '${groupId}')`;
  // `pending` marks a run that hit the error and is still running. It is on neither side, only in runningAfter.
  const before = `(start < toDateTime(${since}) AND NOT pending)`;
  const after = `(start >= toDateTime(${since}) AND NOT pending)`;
  const runningAfter = `countIf(start >= toDateTime(${since}) AND pending) AS runningAfter`;
  const { running, gotPast } = runState({ nowMs, closedEarlier: closedEarlierSql(`projectId = '${sqlString(projectId)}'`, sinceMs - beforeMs) });
  const window = `createdAt >= toDateTime(${seconds(sinceMs - beforeMs)}) AND createdAt <= toDateTime(${Math.ceil(nowMs / 1000)})`;
  const operation = "if(toolName != '' OR modelId != '', toJSONString([toolName, modelId]), '')";
  // An empty environment, trace name or operation is a value like any other (the SDK sends no environment by default).
  // When the error happened in several cohorts before the fix, one that failed in the same-length window comes first,
  // then the one with the most failing runs.
  // Only runs with a matching error are looked up for their start, through the sort key, so the run set stays as
  // small as the failure instead of holding every run from before the fix.
  const [cohort] = await tinybirdRows<{ environment: string; traceName: string; operation: string; cohorts: number }>(`
    SELECT environment, traceName, ${operation} AS operation, count() OVER () AS cohorts
    FROM spans WHERE projectId = '${sqlString(projectId)}' AND ${window} AND ${matches}
      AND runId IN (
        SELECT runId FROM spans WHERE projectId = '${sqlString(projectId)}' AND ${window}
          AND runId IN (SELECT runId FROM spans WHERE projectId = '${sqlString(projectId)}' AND ${window} AND ${matches})
        GROUP BY runId HAVING min(createdAt) < toDateTime(${since}) AND NOT ${running}
      )
    GROUP BY environment, traceName, operation
    ORDER BY max(createdAt) >= toDateTime(${seconds(sinceMs - sameLengthMs)}) DESC, uniqExact(runId) DESC, environment, traceName, operation
    LIMIT 1`);
  if (!cohort) {
    // It never failed this way before the fix: project-wide run counts give context only,
    // and a matching failure is still evidence of recurrence.
    const [recurrence] = await tinybirdRows<{ n: number; total: number; run: string; at: string; latestFailed: number; runningAfter: number }>(`
      SELECT countIf(${after} AND failed) AS n, countIf(${after}) AS total, ${runningAfter},
        argMaxIf(runId, (lastFail, runId), ${after} AND failed) AS run,
        maxIf(lastFail, ${after} AND failed) AS at,
        argMaxIf(failed, (start, runId), ${after}) AS latestFailed
      FROM (
        SELECT runId, min(createdAt) AS start, countIf(${matches}) > 0 AS failed,
          maxIf(createdAt, ${matches}) AS lastFail, failed AND ${running} AS pending
        FROM spans WHERE projectId = '${sqlString(projectId)}' AND ${window}
        GROUP BY runId
      )`);
    const recurring = num(recurrence?.n) > 0;
    const counts = { runsBefore: 0, failedBefore: 0, runsAfter: num(recurrence?.total), failedAfter: num(recurrence?.n), runningAfter: num(recurrence?.runningAfter) };
    return { runsSameLength: 0, check: { groupId, since: new Date(sinceMs).toISOString(), ...counts, status: fixStatus(counts), runsNeeded: null,
      latestRunFailed: num(recurrence?.latestFailed) > 0, returned: false, lastFailedRunId: recurring ? recurrence.run : null, lastFailedAt: recurring ? iso(recurrence.at) : null } };
  }
  // A step with no tool, model or trace name says nothing about which task ran, so any run could be pooled with it.
  const cohortInfo = { environment: cohort.environment, traceName: cohort.traceName, ...operationParts(cohort.operation), others: num(cohort.cohorts) - 1 };
  if (!cohort.traceName && !cohort.operation) {
    return { runsSameLength: 0, check: { groupId, since: new Date(sinceMs).toISOString(), runsBefore: 0, failedBefore: 0, runsAfter: 0, failedAfter: 0,
      status: "not_comparable", runsNeeded: null, cohort: cohortInfo, latestRunFailed: false, returned: false, lastFailedRunId: null, lastFailedAt: null } };
  }
  const recentFrom = seconds(nowMs - RECENT_HOURS * 3_600_000);
  const wantsRecent = nowMs - sinceMs > 2 * RECENT_HOURS * 3_600_000;
  const recent = `(start >= toDateTime(${recentFrom}) AND NOT pending)`;
  const inCohort = `(environment = '${sqlString(cohort.environment)}' AND traceName = '${sqlString(cohort.traceName)}' AND ${operation} = '${sqlString(cohort.operation)}')`;
  const [row] = await tinybirdRows<Record<string, string | number>>(`
    SELECT
      countIf(${before}) AS runsBefore, countIf(${before} AND failed) AS failedBefore, ${runningAfter},
      countIf(${before} AND start >= toDateTime(${seconds(sinceMs - sameLengthMs)})) AS runsSameLength,
      arrayCount(t -> t > maxIf(start, ${before} AND failed), groupArrayIf(start, ${before})) AS quietRunsBefore,
      countIf(${after}) AS runsAfter, countIf(${after} AND failed) AS failedAfter,
      countIf(${before} AND failed AND recovered) AS recoveredBefore, countIf(${after} AND failed AND recovered) AS recoveredAfter,
      countIf(${recent}) AS runsRecent, countIf(${recent} AND failed) AS failedRecent, countIf(${recent} AND failed AND recovered) AS recoveredRecent,
      argMaxIf(runId, (lastFail, runId), ${after} AND failed) AS lastFailedRunId,
      maxIf(lastFail, ${after} AND failed) AS lastFailedAt,
      argMaxIf(failed, (start, runId), ${after}) AS latestFailed,
      countIf(${after} AND NOT failed AND otherError) AS otherErrorsAfter,
      arrayCount(t -> t < minIf(start, ${after} AND failed), groupArrayIf(start, ${after})) AS cleanRunsAfter
    FROM (
      SELECT runId, min(createdAt) AS start, countIf(${matches} AND ${inCohort}) > 0 AS failed,
        maxIf(createdAt, ${matches} AND ${inCohort}) AS lastFail,
        countIf(${IS_ERROR} AND ${inCohort}) > 0 AS otherError,
        -- Only read together with failed, which already means the run hit an error, so this matches the trace list's recovered rule.
        ${gotPast} AS recovered, failed AND ${running} AS pending
      FROM spans
      WHERE projectId = '${sqlString(projectId)}' AND ${window}
      GROUP BY runId
      HAVING countIf(${inCohort}) > 0
    )`);
  const runsAfter = num(row?.runsAfter), failedAfter = num(row?.failedAfter);
  // With no failure since, minIf has no value and the clean stretch is every run since the fix.
  const cleanRunsAfter = failedAfter > 0 ? num(row?.cleanRunsAfter) : runsAfter;
  const counts = {
    runsBefore: num(row?.runsBefore), failedBefore: num(row?.failedBefore), runsAfter, failedAfter,
    recoveredBefore: num(row?.recoveredBefore), recoveredAfter: num(row?.recoveredAfter), cleanRunsAfter, runsSinceReturn: runsAfter - cleanRunsAfter,
    otherErrorsAfter: num(row?.otherErrorsAfter),
    ...(beforeMs > sameLengthMs && { quietRunsBefore: num(row?.quietRunsBefore) }),
    runningAfter: num(row?.runningAfter),
  };
  // Nothing reached the failing step: say whether the agent ran at all, so clean-looking runs are not read as evidence.
  const [missed] = runsAfter > 0 ? [] : await tinybirdRows<{ n: number }>(`
    SELECT count() AS n FROM (
      SELECT runId FROM spans WHERE projectId = '${sqlString(projectId)}' AND ${window}
        AND runId IN (SELECT runId FROM spans WHERE projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${since})
          AND environment = '${sqlString(cohort.environment)}' AND traceName = '${sqlString(cohort.traceName)}')
      GROUP BY runId HAVING min(createdAt) >= toDateTime(${since})
    )`);
  const failedSince = counts.failedAfter > 0 && row?.lastFailedRunId;
  const recentCounts = wantsRecent ? { runs: num(row?.runsRecent), failed: num(row?.failedRecent), recovered: num(row?.recoveredRecent) } : undefined;
  const status = fixStatus(counts, recentCounts);
  return { runsSameLength: num(row?.runsSameLength), check: {
    groupId, since: new Date(sinceMs).toISOString(), ...counts, status, runsNeeded: runsNeeded(counts),
    ...(runsAfter === 0 && { runsWithoutStep: Math.max(0, num(missed?.n) - counts.runningAfter) }),
    latestRunFailed: num(row?.latestFailed) > 0,
    ...(recentCounts && { recent: { ...recentCounts, hours: RECENT_HOURS } }),
    cohort: cohortInfo,
    returned: status === "came_back" && returnedAfterCleanStretch(counts),
    lastFailedRunId: failedSince ? String(row.lastFailedRunId) : null,
    lastFailedAt: failedSince ? iso(String(row.lastFailedAt)) : null,
  } };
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
const listCheckCache = new Map<string, { at: number; check: Promise<FixCheck> }>();

/**
 * Adds a fix check, counted from the resolve time, to the first few resolved or came-back error groups. Groups resolved
 * more than 90 days ago are skipped, results are reused for a minute (the list refreshes often) and shared with list loads that ask while a check is
 * still running, and a failed check leaves that group without one so the list still loads.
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
    let entry = listCheckCache.get(key);
    if (!entry || now - entry.at >= LIST_CHECK_TTL_MS) {
      if (listCheckCache.size > 1000) listCheckCache.clear();
      const fresh = { at: now, check: check(projectId, group.id, resolvedAt[group.id], now) };
      listCheckCache.set(key, fresh);
      fresh.check.catch(() => { if (listCheckCache.get(key) === fresh) listCheckCache.delete(key); });
      entry = fresh;
    }
    try {
      return { ...group, fixCheck: await entry.check };
    } catch (error) {
      await onError?.(error);
      return group;
    }
  }));
}

/** The came-back check only searches this far back, so a pass every few minutes stays cheap. */
export const CAME_BACK_LOOKBACK_MS = 2 * 86_400_000;
export type CameBack = { id: string; runId: string; seenAt: number; error: string };

/** Without a closing root step, a run is not judged before nothing has started in it for this long. */
const QUIET_FINISH_MS = 5 * 60_000;

/**
 * Resolved groups (resolve time in ms by group id) that failed again after their resolve time, each with the newest
 * run that hit it and a short error text. Only errors from the last two days are searched. A run counts only once it
 * has finished without getting past the error: a run still going may yet recover, and one that did recover did not
 * fail, so neither raises a "came back" alert. Such a run is picked up by a later pass once it ends failed.
 */
export async function cameBackGroups(projectId: string, resolvedAt: Record<string, number>, now = Date.now()): Promise<CameBack[]> {
  const watched = Object.fromEntries(Object.entries(resolvedAt).filter(([id]) => GROUP_ID.test(id)).slice(0, MAX_RESOLVED_IN_QUERY));
  const condition = unresolvedGroupCondition(watched, "id", "max(createdAt)");
  if (!condition) return [];
  const from = Math.max(Math.min(...Object.values(watched)), now - CAME_BACK_LOOKBACK_MS);
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${seconds(from)})`;
  // A run can have started long before the error, and its first step is the one that says how it ended.
  const wholeRuns = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${seconds(from - MAX_BEFORE_DAYS * 86_400_000)})`;
  const { running, gotPast } = runState({ nowMs: now });
  const ids = Object.keys(watched).map((id) => `'${id}'`).join(",");
  const finished = `(countIf(parentSpanId = '' AND spanType IN ('run_end', 'error')) > 0 OR max(createdAt) < toDateTime(${seconds(now - QUIET_FINISH_MS)}))`;
  const rows = await tinybirdRows<{ id: string; tool: string; errorType: string; sample: string; latestRunId: string; lastSeen: string }>(`
    SELECT ${ERROR_GROUP_ID} AS id, if(toolName != '', toolName, modelId) AS tool, errorType,
      ${errorEnds("argMax(errorMessage, createdAt)")} AS sample, argMax(runId, createdAt) AS latestRunId, max(createdAt) AS lastSeen
    FROM spans
    WHERE ${scope} AND ${IS_ERROR} AND ${ERROR_GROUP_ID} IN (${ids})
      AND runId IN (
        SELECT runId FROM spans
        WHERE ${wholeRuns} AND runId IN (SELECT runId FROM spans WHERE ${scope} AND ${IS_ERROR} AND ${ERROR_GROUP_ID} IN (${ids}))
        GROUP BY runId HAVING ${finished} AND NOT ${running} AND NOT ${gotPast}
      )
    GROUP BY id, tool, errorType
    HAVING ${condition}`);
  return rows.map((row) => ({
    id: row.id, runId: row.latestRunId, seenAt: Date.parse(iso(row.lastSeen)),
    error: [row.tool, row.errorType, readableError(dropCutWords(row.sample))].filter(Boolean).join(" · "),
  }));
}
