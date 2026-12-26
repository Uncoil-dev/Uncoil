import type { FixCohort } from "./fix-cohort";
import { ERROR_GROUP_ID, IS_ERROR, sqlString, tinybirdRows } from "./tinybird";
import { ENDED_WITH_RUN_END, START_MS_EXPR } from "./trace-list-sql";

/** A tool that came back empty in the runs that failed, and still does since the fix. */
export type EmptyStep = {
  toolName: string;
  /** Runs before the fix that failed this way, and in how many of them the tool came back empty. */
  failedBefore: number; emptyBefore: number;
  /**
   * Runs of the same agent since the fix, whether or not they reached the step that failed, and in how many the tool
   * came back empty and the step that failed did not go through.
   */
  runsAfter: number; emptyAfter: number;
  lastRunId: string;
};

/** A few runs can share an empty result by chance. */
const MIN_FAILED = 3;
const MIN_GOOD = 5;
/** It goes with the failure when nearly every failed run has it and hardly any good run does. */
const FAILED_SHARE = 0.8;
const GOOD_SHARE = 0.1;
/** A run without an end that sent a step this recently may still be going, so it is left out. */
const STILL_GOING_MS = 10 * 60_000;
/** Tools that are looked at when several came back empty in the failed runs. */
const MAX_TOOLS = 5;

/**
 * A result with nothing in it: `[]`, `{}`, `null`, or JSON that holds one of those and otherwise only zeros, false and
 * empty text, such as {"count":0,"orders":[]}.
 */
const EMPTY = String.raw`(length(output) BETWEEN 2 AND 1000 AND match(output, '\\[\\s*\\]|\\{\\s*\\}|null')
  AND match(replaceRegexpAll(output, '"[^"]*"\\s*:', ''), '^(\\s|[\\[\\]{},]|null|false|""|0)*$'))`;
/** A step that returned an error as its result, such as {"error":"order_id is missing"}. */
const RETURNED_ERROR = String.raw`match(output, '"error"\\s*:\\s*("[^"]|\\{|true)')`;

const num = (value: unknown) => Number(value) || 0;
const quoted = (value: string) => `'${sqlString(value)}'`;

/**
 * The error can stop while its cause stays, for example when a fix blocks the step that failed. When a tool came back
 * empty in the runs that failed, hardly ever in good ones, and still does at half the earlier rate or more, this names
 * it. A run where the tool that failed goes through after the empty result is not counted: the agent handled it there.
 * A model call says too little for that, since most runs make several. For
 * the others it can't tell whether the agent did the right thing; someone has to read a run for that.
 */
export async function stillEmptyStep(projectId: string, groupId: string, sinceMs: number, nowMs: number, beforeMs: number, cohort: FixCohort): Promise<EmptyStep | null> {
  const since = `toDateTime(${Math.floor(sinceMs / 1000)})`;
  const agent = `projectId = ${quoted(projectId)} AND environment = ${quoted(cohort.environment)} AND traceName = ${quoted(cohort.traceName)}
    AND createdAt >= toDateTime(${Math.floor((sinceMs - beforeMs) / 1000)}) AND createdAt <= toDateTime(${Math.ceil(nowMs / 1000)})`;
  const matches = `(${IS_ERROR} AND ${ERROR_GROUP_ID} = '${groupId}')`;
  const failedRuns = `SELECT runId FROM spans WHERE ${agent} AND createdAt < ${since} AND ${matches}`;
  // Only the failed runs are read first. Most errors have no such tool, and the check ends here.
  const tools = (await tinybirdRows<{ toolName: string }>(`
    SELECT toolName FROM spans
    WHERE ${agent} AND runId IN (${failedRuns}) AND toolName NOT IN ('', ${quoted(cohort.toolName)}) AND NOT ${IS_ERROR} AND ${EMPTY}
    GROUP BY toolName HAVING uniqExact(runId) >= ${MIN_FAILED} ORDER BY uniqExact(runId) DESC, toolName LIMIT ${MAX_TOOLS}`)).map((row) => row.toolName);
  if (!tools.length) return null;
  const names = tools.map(quoted).join(", ");
  const failedStep = cohort.toolName ? `(toolName = ${quoted(cohort.toolName)} AND modelId = ${quoted(cohort.modelId)})` : "0";
  const isEmpty = `(toolName IN (${names}) AND ${EMPTY})`;
  const at = `(createdAt, ${START_MS_EXPR})`;
  // Results are read only for these tools and the step that failed; the other steps give the run's start and state.
  const rows = await tinybirdRows<Record<string, string | number>>(`
    SELECT tool, countIf(before AND failed) AS failedBefore, countIf(before AND failed AND has(empties, tool)) AS emptyBefore,
      countIf(before AND NOT failed) AS goodBefore, countIf(before AND NOT failed AND has(empties, tool)) AS goodEmpty,
      countIf(NOT before) AS runsAfter, countIf(NOT before AND has(empties, tool) AND NOT wentThrough) AS emptyAfter,
      argMaxIf(runId, (start, runId), NOT before AND has(empties, tool) AND NOT wentThrough) AS lastRunId
    FROM (
      SELECT runId, min(createdAt) AS start, start < ${since} AS before, countIf(${matches}) > 0 AS failed
      FROM spans WHERE ${agent} GROUP BY runId HAVING ${ENDED_WITH_RUN_END} OR countIf(${IS_ERROR}) > 0 OR max(createdAt) < toDateTime(${Math.floor((nowMs - STILL_GOING_MS) / 1000)})
    ) AS runs
    LEFT JOIN (
      SELECT runId, groupUniqArrayIf(toolName, ${isEmpty}) AS empties,
        countIf(${failedStep} AND NOT ${RETURNED_ERROR}) > 0 AND maxIf(${at}, ${failedStep} AND NOT ${RETURNED_ERROR}) >= minIf(${at}, ${isEmpty}) AS wentThrough
      FROM spans WHERE ${agent} AND (toolName IN (${names}) OR ${failedStep}) AND NOT ${IS_ERROR} GROUP BY runId
    ) AS results USING (runId)
    ARRAY JOIN [${names}] AS tool
    GROUP BY tool ORDER BY emptyBefore DESC, emptyAfter DESC, tool`);
  for (const row of rows) {
    const [failedBefore, emptyBefore, goodBefore, goodEmpty, runsAfter, emptyAfter] = ["failedBefore", "emptyBefore", "goodBefore", "goodEmpty", "runsAfter", "emptyAfter"].map((key) => num(row[key]));
    const goesWithFailure = emptyBefore >= MIN_FAILED && emptyBefore >= FAILED_SHARE * failedBefore && goodBefore >= MIN_GOOD && goodEmpty <= GOOD_SHARE * goodBefore;
    if (goesWithFailure && emptyAfter >= 2 && emptyAfter / runsAfter >= emptyBefore / (failedBefore + goodBefore) / 2) {
      return { toolName: String(row.tool), failedBefore, emptyBefore, runsAfter, emptyAfter, lastRunId: String(row.lastRunId) };
    }
  }
  return null;
}
