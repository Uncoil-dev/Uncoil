import { isTimeoutEvidence } from "./delivery-uncertainty";
import { applyResolutions, type ResolvedAtBySignature } from "./error-group-resolution";
import { runTime } from "@/components/dashboard/hub/overview-format";
import { checkFix } from "./fix-check";
import { buildFixPrompt, fixPromptForRun } from "./fix-prompt";
import { movedAFifth, slotStarts, stepBoxes, type LastRun, type OpenFailure, type OverviewRange, type PeriodTotals, type ProjectNote, type ProjectNumbers, type ProjectsOverview, type StepBox } from "./projects-overview";
import { readableError, shortError } from "./readable-error";
import { effectiveRetentionDays } from "./retention";
import { TEST_TRACE_TAG } from "./span-pipeline";
import { hideErrorSecrets, hideListSecrets } from "./stored-secrets";
import { ERROR_GROUP_ID, ERROR_TOOL, finishedExpr, getRunSummary, getSpansForRun, getStepsForRun, INPUT_PREVIEW_EXPR, IS_ERROR, sqlString, tinybirdRows, traceAgentVersions } from "./tinybird";
import { closedEarlierSql, FAILED_RUN, leanAggregate, runOutcomeSql, RUN_NAME, UNKNOWN_COST_STEPS } from "./trace-list-sql";

export type OverviewProject = { _id: string; planTier?: string; retentionDays?: number };

const DAY = 86_400_000;
/** An error that also happened this long before the range is not said to have started inside it. */
const EARLIER_DAYS = 7;
const FAILURES_PER_PROJECT = 20;
/** Enough to count the users hit by one failure; the page says "or more" at this number. */
export const MAX_COUNTED_USERS = 1000;

const IS_TEST = `has(tags, '${TEST_TRACE_TAG}')`;
const seconds = (ms: number) => Math.floor(ms / 1000);
const iso = (value: string) => new Date(`${value.replace(" ", "T")}Z`).toISOString();
const list = (ids: readonly string[]) => ids.map((id) => `'${sqlString(id)}'`).join(",");
const inProjects = (ids: readonly string[]) => `projectId IN (${list(ids)})`;
const between = (from: number, to: number) => `createdAt >= toDateTime(${seconds(from)}) AND createdAt <= toDateTime(${Math.ceil(to / 1000)})`;

/** Like uniqueSpans, for several projects at once: two projects can use the same run id. */
const spansOf = (where: string) => `(SELECT * FROM spans WHERE ${where} LIMIT 1 BY projectId, runId, spanId, streamSequence, createdAt) AS spans`;

type PeriodRow = Record<`${"runs" | "failed" | "cost" | "unknown" | "timed" | "median"}${"" | "Before"}`, string | number>;
type NumbersRow = PeriodRow & { projectId: string; slotRuns: (string | number)[]; slotFailed: (string | number)[]; models: string[] };

const period = (row: PeriodRow | undefined, suffix: "" | "Before"): PeriodTotals => ({
  runs: Number(row?.[`runs${suffix}`] ?? 0),
  failed: Number(row?.[`failed${suffix}`] ?? 0),
  costUsd: Number(row?.[`cost${suffix}`] ?? 0),
  unknownCostSteps: Number(row?.[`unknown${suffix}`] ?? 0),
  medianMs: Number(row?.[`timed${suffix}`] ?? 0) ? Number(row![`median${suffix}`]) : null,
});

/** Runs, failures, cost and median time per project, for the range and the same length of time before it. The row with an empty project id is all of them together. */
async function readNumbers(ids: string[], slots: number[], now: number) {
  const from = slots[0];
  const totals = (when: string, suffix: string) => `
    countIf(${when}) AS runs${suffix}, countIf(${when} AND ${FAILED_RUN}) AS failed${suffix}, sumIf(totalCostUsd, ${when}) AS cost${suffix},
    sumIf(unknownCostSteps, ${when}) AS unknown${suffix}, countIf(${when} AND finished) AS timed${suffix}, quantileExactIf(0.5)(durationMs, ${when} AND finished) AS median${suffix}`;
  const inRange = `startedAt >= toDateTime(${seconds(from)})`;
  const closedEarlier = closedEarlierSql(inProjects(ids), from - (now - from));
  const slot = `arrayLastIndex(start -> start <= toUnixTimestamp(startedAt), [${slots.map(seconds).join(",")}])`;
  return tinybirdRows<NumbersRow>(`
    SELECT projectId, ${totals(inRange, "")}, ${totals(`NOT ${inRange}`, "Before")},
      sumForEach(arrayMap(i -> toUInt64(i = slot), range(1, ${slots.length + 1}))) AS slotRuns,
      sumForEach(arrayMap(i -> toUInt64(i = slot AND ${FAILED_RUN}), range(1, ${slots.length + 1}))) AS slotFailed,
      topKIf(1)(model, model != '' AND ${inRange}) AS models
    FROM (
      SELECT projectId, ${leanAggregate(closedEarlier)}, ${UNKNOWN_COST_STEPS}, ${finishedExpr(closedEarlier)} AS finished,
        argMaxIf(modelId, costUsd, modelId != '') AS model, ${slot} AS slot
      FROM ${spansOf(`${inProjects(ids)} AND ${between(from - (now - from), now)}`)}
      GROUP BY projectId, runId HAVING countIf(${IS_TEST}) = 0
    ) GROUP BY projectId WITH ROLLUP`);
}

/** Cost since the first of the month (UTC), the calendar the plan and budgets use. */
async function readMonth(ids: string[], now: number) {
  const start = new Date(now);
  const from = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1);
  const rows = await tinybirdRows<{ projectId: string; cost: string | number; unknownCostSteps: string | number }>(`
    SELECT projectId, sum(costUsd) AS cost, ${UNKNOWN_COST_STEPS} FROM ${spansOf(`${inProjects(ids)} AND ${between(from, now)} AND NOT ${IS_TEST}`)} GROUP BY projectId`);
  return new Map(rows.map((row) => [row.projectId, { costUsd: Number(row.cost), unknownCostSteps: Number(row.unknownCostSteps) }]));
}

/** The newest run of every project, however old. A project with test runs only has an empty run id. */
async function readLastRunIds(ids: string[]) {
  return tinybirdRows<{ projectId: string; runId: string; at: string }>(`
    SELECT projectId, argMaxIf(runId, tuple(createdAt, runId), NOT ${IS_TEST}) AS runId, maxIf(createdAt, NOT ${IS_TEST}) AS at
    FROM spans WHERE ${inProjects(ids)} GROUP BY projectId`);
}

async function readLastRuns(last: { projectId: string; runId: string }[]) {
  if (!last.length) return new Map<string, LastRun>();
  const runs = last.map((run) => `('${sqlString(run.projectId)}','${sqlString(run.runId)}')`).join(",");
  const rows = await tinybirdRows<{ projectId: string; runId: string; lastSeenAt: string; spanCount: string | number; failed: number; finished: number; preview: string; name: string }>(`
    SELECT projectId, ${leanAggregate()}, ${FAILED_RUN} AS failed, ${finishedExpr()} AS finished, ${INPUT_PREVIEW_EXPR} AS preview, ${RUN_NAME} AS name
    FROM ${spansOf(`(projectId, runId) IN (${runs})`)} GROUP BY projectId, runId`);
  const previews = new Map(await Promise.all(rows.map(async (row) =>
    [row.projectId, (await hideListSecrets(row.projectId, [{ inputPreview: row.preview }]))[0].inputPreview] as const)));
  return new Map(rows.map((row) => [row.projectId, {
    runId: row.runId, at: iso(row.lastSeenAt), state: Number(row.failed) ? "failed" : Number(row.finished) ? "finished" : "running",
    steps: Number(row.spanCount), preview: previews.get(row.projectId) ?? "", name: row.name,
  } satisfies LastRun]));
}

type FailureRow = {
  projectId: string; id: string; tool: string; errorType: string; sample: string; anyTimedOut: number;
  runs: string | number; users: string[]; firstSeen: string; lastSeen: string; sampleRunId: string; sampleSpanId: string;
};

/** What failed runs failed at, per project. Only the step where an error began counts, and runs that recovered are left out. */
async function readFailures(ids: string[], from: number, now: number) {
  const where = `${inProjects(ids)} AND ${between(from, now)}`;
  return tinybirdRows<FailureRow>(`
    SELECT projectId, ${ERROR_GROUP_ID} AS id, ${ERROR_TOOL} AS tool, errorType,
      substring(argMax(errorMessage, createdAt), 1, 2000) AS sample, max(timedOut) AS anyTimedOut, uniqExact(runId) AS runs,
      groupUniqArrayIf(${MAX_COUNTED_USERS})(if(endUserId != '', endUserId, runUser), endUserId != '' OR runUser != '') AS users,
      min(createdAt) AS firstSeen, max(createdAt) AS lastSeen,
      argMax(runId, tuple(createdAt, runId)) AS sampleRunId, argMax(spanId, tuple(createdAt, runId)) AS sampleSpanId
    FROM ${spansOf(`${where} AND ${IS_ERROR}`)} INNER JOIN (
      SELECT projectId, runId, groupArrayIf(parentSpanId, ${IS_ERROR}) AS failedParents, argMinIf(endUserId, createdAt, endUserId != '') AS runUser,
        ${runOutcomeSql(closedEarlierSql(inProjects(ids), from))}
      FROM ${spansOf(where)} GROUP BY projectId, runId HAVING ${FAILED_RUN} AND countIf(${IS_TEST}) = 0
    ) AS failedRuns USING (projectId, runId)
    WHERE NOT has(failedParents, spanId)
    GROUP BY projectId, id, tool, errorType
    ORDER BY runs DESC, id LIMIT ${FAILURES_PER_PROJECT} BY projectId`);
}

/** Which of these errors a project already had in the week before the range. */
async function readEarlier(rows: FailureRow[], from: number) {
  if (!rows.length) return new Set<string>();
  const found = await tinybirdRows<{ projectId: string; id: string }>(`
    SELECT DISTINCT projectId, ${ERROR_GROUP_ID} AS id FROM spans
    WHERE ${inProjects([...new Set(rows.map((row) => row.projectId))])} AND createdAt >= toDateTime(${seconds(from - EARLIER_DAYS * DAY)}) AND createdAt < toDateTime(${seconds(from)})
      AND ${IS_ERROR} AND id IN (${list([...new Set(rows.map((row) => row.id))])})`);
  return new Set(found.map((row) => `${row.projectId} ${row.id}`));
}

/** The same error in several projects is one failure, with the runs of each project beside it. */
export function mergeFailures(rows: FailureRow[], earlier: Set<string>): OpenFailure[] {
  const merged = new Map<string, OpenFailure & { userIds: Set<string> }>();
  for (const row of rows) {
    const runs = Number(row.runs), lastSeen = iso(row.lastSeen);
    const sample = { projectId: row.projectId, runId: row.sampleRunId, spanId: row.sampleSpanId };
    const failure = merged.get(row.id) ?? { id: row.id, step: row.tool, timedOut: false, runs: 0, users: 0, lastSeen: "", projects: [], sample, userIds: new Set<string>() };
    failure.timedOut ||= isTimeoutEvidence({ errorType: row.errorType, errorMessage: row.sample, timedOut: Boolean(Number(row.anyTimedOut)) });
    failure.runs += runs;
    for (const user of row.users) failure.userIds.add(user);
    if (lastSeen > failure.lastSeen) Object.assign(failure, { lastSeen, sample });
    failure.projects.push({ projectId: row.projectId, runs, since: earlier.has(`${row.projectId} ${row.id}`) ? null : iso(row.firstSeen) });
    merged.set(row.id, failure);
  }
  return [...merged.values()]
    .map(({ userIds, ...failure }) => ({ ...failure, users: Math.min(userIds.size, MAX_COUNTED_USERS), projects: failure.projects.sort((a, b) => b.runs - a.runs) }))
    // A step with a name says more than one without, so it goes first when both failed as many runs.
    .sort((a, b) => b.runs - a.runs || Number(b.step !== "") - Number(a.step !== "") || b.users - a.users || b.lastSeen.localeCompare(a.lastSeen));
}

/**
 * Every number on the All projects page for these projects, read in one go. The caller must have checked that the
 * viewer may see each of them. Without a picked range it is the shortest one in which something ran.
 */
export async function readProjectsOverview(
  projects: readonly OverviewProject[],
  picked: OverviewRange | null,
  timeZone: string,
  resolvedIn: (projectId: string) => Promise<ResolvedAtBySignature>,
  now = Date.now(),
): Promise<ProjectsOverview> {
  const ids = projects.map((project) => project._id);
  const lastIds = ids.length ? await readLastRunIds(ids) : [];
  const newest = Math.max(0, ...lastIds.filter((run) => run.runId).map((run) => Date.parse(iso(run.at))));
  const quietDay = now - newest >= DAY;
  const range = picked ?? (!quietDay || !newest ? "24h" : now - newest < 7 * DAY ? "7d" : "30d");
  const slots = slotStarts(range, now, timeZone);
  const from = slots[0];
  if (!ids.length) return { now, range, quietDay, slots, projects: [], totals: { ...period(undefined, ""), before: null }, failures: [] };

  const [rows, months, last, failed] = await Promise.all([
    readNumbers(ids, slots, now),
    readMonth(ids, now),
    readLastRuns(lastIds.filter((run) => run.runId)),
    readFailures(ids, from, now).then(async (all) => {
      const resolved = new Map(await Promise.all([...new Set(all.map((row) => row.projectId))].map(async (id) => [id, await resolvedIn(id)] as const)));
      const open = all.filter((row) => applyResolutions([row], resolved.get(row.projectId) ?? {}, false).length);
      return mergeFailures(open, await readEarlier(open, from));
    }),
  ]);

  const byProject = new Map(rows.map((row) => [row.projectId, row]));
  const known = new Set(lastIds.map((run) => run.projectId));
  // The time before the range is only complete when the plan keeps data that long.
  const keepsBefore = (project: OverviewProject) => {
    const days = effectiveRetentionDays(project.planTier, project.retentionDays);
    return days === null || 2 * (now - from) <= days * DAY;
  };
  return {
    now, range, quietDay, slots, failures: failed,
    totals: { ...period(byProject.get(""), ""), before: projects.every(keepsBefore) ? period(byProject.get(""), "Before") : null },
    projects: projects.map((project): ProjectNumbers => {
      const row = byProject.get(project._id);
      const lastRun = last.get(project._id) ?? null;
      return {
        projectId: project._id, ...period(row, ""),
        slots: row ? row.slotRuns.map(Number) : slots.map(() => 0),
        failedSlots: row ? row.slotFailed.map(Number) : slots.map(() => 0),
        before: keepsBefore(project) ? period(row, "Before") : null,
        month: months.get(project._id) ?? { costUsd: 0, unknownCostSteps: 0 },
        model: row?.models[0] ?? "",
        last: lastRun,
        onlyTests: !lastRun && known.has(project._id),
      };
    }),
  };
}

/** Longest run whose recorded text is read for a fix prompt. */
const PROMPT_MAX_STEPS = 400;

export type FailedRunDetails = { boxes: StepBox[]; reason: string; prompt: string | null; repo: string };

/** The newest run of the same agent from the last week that got past this step without an error. */
async function runThatWorked(projectId: string, agent: string, step: string, now: number) {
  if (!agent || !step) return null;
  const [row] = await tinybirdRows<{ runId: string }>(`
    SELECT runId FROM (
      SELECT ${leanAggregate()}, ${finishedExpr()} AS finished, ${RUN_NAME} AS agent FROM ${spansOf(`${inProjects([projectId])} AND ${between(now - EARLIER_DAYS * DAY, now)}`)}
      GROUP BY runId HAVING errorCount = 0 AND finished AND agent = '${sqlString(agent)}' AND countIf(${ERROR_TOOL} = '${sqlString(step)}') > 0
    ) ORDER BY startedAt DESC, runId LIMIT 1`);
  return row?.runId ?? null;
}

/** The steps of one failed run as boxes, why it stopped in a few words, and the prompt that hands the fix to a coding agent. */
export async function readFailedRun(projectId: string, runId: string, spanId: string, now = Date.now()): Promise<FailedRunDetails | null> {
  const steps = await hideErrorSecrets(projectId, await getStepsForRun(runId, projectId));
  const failing = steps.find((step) => step.spanId === spanId);
  if (!failing) return null;
  const [summary, spans] = await Promise.all([getRunSummary(projectId, runId), steps.length <= PROMPT_MAX_STEPS ? getSpansForRun(runId, projectId).then((all) => hideErrorSecrets(projectId, all)) : []]);
  const workedId = await runThatWorked(projectId, summary?.traceName ?? "", failing.toolName || failing.modelId, now);
  const worked = workedId ? await getStepsForRun(workedId, projectId) : [];
  const timedOut = isTimeoutEvidence(failing);
  return {
    boxes: stepBoxes(steps, spanId, worked),
    reason: timedOut ? (failing.latencyMs > 0 ? `no answer after ${runTime(failing.latencyMs)}` : "no answer") : shortError(readableError(failing.errorMessage) || failing.errorType),
    prompt: spans.length ? buildFixPrompt(spans, spanId) ?? fixPromptForRun("failed", spans) : null,
    repo: summary?.tags.find((tag) => tag.startsWith("github:"))?.slice("github:".length) ?? "",
  };
}

/** Runs each prompt version needs before their times are compared. */
const NOTE_MIN_RUNS = 5;

/** Good news and changes about one project that take reads of their own: a fix that worked this week, or a prompt change that moved the time per run. */
export async function readProjectNote(projectId: string, fromMs: number, resolvedAt: ResolvedAtBySignature, now = Date.now()): Promise<ProjectNote> {
  const recent = Object.entries(resolvedAt).filter(([id, at]) => /^[0-9a-f]{1,32}$/.test(id) && at >= now - EARLIER_DAYS * DAY).sort((a, b) => b[1] - a[1]).slice(0, 3);
  for (const [id, at] of recent) {
    if ((await checkFix(projectId, id, at, now)).status !== "fixed") continue;
    const [row] = await tinybirdRows<{ step: string }>(`SELECT ${ERROR_TOOL} AS step FROM spans WHERE ${inProjects([projectId])} AND ${between(at - 30 * DAY, at)} AND ${IS_ERROR} AND ${ERROR_GROUP_ID} = '${id}' LIMIT 1`);
    if (row?.step) return { fixed: { step: row.step } };
  }
  const [agent] = await traceAgentVersions(projectId, { fromMs: fromMs - (now - fromMs), toMs: now });
  const [latest, previous] = agent?.versions ?? [];
  if (!latest || !previous || Date.parse(latest.startedAt) < fromMs || Math.min(latest.runs, previous.runs) < NOTE_MIN_RUNS) return {};
  return movedAFifth(latest.p50DurationMs, previous.p50DurationMs, previous.runs) ? { prompt: { at: latest.startedAt, faster: latest.p50DurationMs < previous.p50DurationMs } } : {};
}
