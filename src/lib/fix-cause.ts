import type { FixCohort } from "./fix-cohort";
import { ERROR_GROUP_ID, IS_ERROR, sqlString, tinybirdRows } from "./tinybird";

/** A tool that came back empty in the runs that failed, and still does since the fix. */
export type EmptyStep = {
  toolName: string;
  /** Runs before the fix that failed this way, and in how many of them the tool came back empty. */
  failedBefore: number; emptyBefore: number;
  /** Runs of the same agent since the fix, whether or not they reached the step that failed, and in how many the tool came back empty. */
  runsAfter: number; emptyAfter: number;
  lastRunId: string;
};

/** A few runs can share an empty result by chance. */
const MIN_FAILED = 3;
const MIN_GOOD = 5;
/** It goes with the failure when nearly every failed run has it and hardly any good run does. */
const FAILED_SHARE = 0.8;
const GOOD_SHARE = 0.1;

/**
 * A result with nothing in it: `[]`, `{}`, `null`, or JSON that holds one of those and otherwise only zeros, false and
 * empty text, such as {"count":0,"orders":[]}.
 */
const EMPTY = String.raw`(length(output) BETWEEN 2 AND 1000 AND match(output, '\\[\\s*\\]|\\{\\s*\\}|null')
  AND match(replaceRegexpAll(output, '"[^"]*"\\s*:', ''), '^(\\s|[\\[\\]{},]|null|false|""|0)*$'))`;

const num = (value: unknown) => Number(value) || 0;

/**
 * The error can stop while its cause stays, for example when a fix blocks the step that failed. When a tool came back
 * empty in the runs that failed, hardly ever in good ones, and still does at half the earlier rate or more, this names
 * it. It can't tell whether the agent now handles the empty result well; someone has to read a run for that.
 */
export async function stillEmptyStep(projectId: string, groupId: string, sinceMs: number, nowMs: number, beforeMs: number, cohort: FixCohort): Promise<EmptyStep | null> {
  const since = Math.floor(sinceMs / 1000);
  const agent = `projectId = '${sqlString(projectId)}' AND environment = '${sqlString(cohort.environment)}' AND traceName = '${sqlString(cohort.traceName)}'
    AND createdAt >= toDateTime(${Math.floor((sinceMs - beforeMs) / 1000)}) AND createdAt <= toDateTime(${Math.ceil(nowMs / 1000)})`;
  const matches = `(${IS_ERROR} AND ${ERROR_GROUP_ID} = '${groupId}')`;
  const failedRuns = `SELECT runId FROM spans WHERE ${agent} AND createdAt < toDateTime(${since}) AND ${matches}`;
  // Only the failed runs are read first. Most errors have no such tool, and the check ends here.
  const [tool] = await tinybirdRows<{ toolName: string }>(`
    SELECT toolName FROM spans
    WHERE ${agent} AND runId IN (${failedRuns}) AND toolName NOT IN ('', '${sqlString(cohort.toolName)}') AND NOT ${IS_ERROR} AND ${EMPTY}
    GROUP BY toolName HAVING uniqExact(runId) >= ${MIN_FAILED} ORDER BY uniqExact(runId) DESC, min(createdAt) DESC, toolName LIMIT 1`);
  if (!tool) return null;
  const [row] = await tinybirdRows<Record<string, string | number>>(`
    SELECT countIf(before AND failed) AS failedBefore, countIf(before AND failed AND empty) AS emptyBefore,
      countIf(before AND NOT failed) AS goodBefore, countIf(before AND NOT failed AND empty) AS goodEmpty,
      countIf(NOT before) AS runsAfter, countIf(NOT before AND empty) AS emptyAfter, argMaxIf(runId, (start, runId), NOT before AND empty) AS lastRunId
    FROM (
      SELECT runId, min(createdAt) AS start, start < toDateTime(${since}) AS before, countIf(${matches}) > 0 AS failed,
        countIf(toolName = '${sqlString(tool.toolName)}' AND NOT ${IS_ERROR} AND ${EMPTY}) > 0 AS empty
      FROM spans WHERE ${agent} GROUP BY runId
    )`);
  const [failedBefore, emptyBefore, goodBefore, goodEmpty, runsAfter, emptyAfter] = ["failedBefore", "emptyBefore", "goodBefore", "goodEmpty", "runsAfter", "emptyAfter"].map((key) => num(row?.[key]));
  const goesWithFailure = emptyBefore >= MIN_FAILED && emptyBefore >= FAILED_SHARE * failedBefore && goodBefore >= MIN_GOOD && goodEmpty <= GOOD_SHARE * goodBefore;
  const rateBefore = (emptyBefore + goodEmpty) / (failedBefore + goodBefore);
  if (!goesWithFailure || emptyAfter < 2 || emptyAfter / runsAfter < rateBefore / 2) return null;
  return { toolName: tool.toolName, failedBefore, emptyBefore, runsAfter, emptyAfter, lastRunId: String(row.lastRunId) };
}
