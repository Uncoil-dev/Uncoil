import { sqlString, tinybirdRows } from "./tinybird";
import { closedEarlierSql, failedRunIdsSql, spansWithRunIdentity, UNKNOWN_COST, UNKNOWN_COST_STEPS } from "./trace-list-sql.ts";
import type { GroupFilters, GroupKind } from "./group-filters";

/** Sessions group steps by sessionId, users by endUserId. `other` is the id of the opposite kind. */
const KEYS: Record<GroupKind, { key: string; other: string }> = {
  session: { key: "sessionId", other: "endUserId" },
  user: { key: "endUserId", other: "sessionId" },
};

const SORT_COLUMN: Record<string, string> = {
  lastSeenAt: "lastSeenAt", firstSeenAt: "firstSeenAt", runs: "runs", failedRuns: "failedRuns",
  totalCostUsd: "totalCostUsd", tokens: "inputTokens + outputTokens", spanSeconds: "spanSeconds", id: "id",
};

export type GroupRow = {
  id: string; runs: number; spanCount: number; failedRuns: number; totalCostUsd: number; unknownCostSteps?: number;
  inputTokens: number; outputTokens: number; firstSeenAt: string; lastSeenAt: string; spanSeconds: number;
  /** How many of the opposite kind (users in a session, sessions of a user) and the first one seen. */
  others: number; other: string; environment: string; topModel: string;
  /** Rule-based labels such as "Possible frustration" (sessions only). */
  labels: string[];
  /** Which runs failed (true), oldest first. Set where the page draws one square per run. */
  outcomes?: boolean[];
};

export type GroupStats = { groups: number; runs: number; failedRuns: number; groupsWithErrors: number; totalCostUsd: number; unknownCostSteps?: number; tokens: number };

/** Runs that carry no user id, shown as one extra "(no user)" row so the page adds up. */
export type UntaggedRuns = { runs: number; failedRuns: number; totalCostUsd: number; unknownCostSteps?: number };

const num = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Match whole runs by name so unnamed child spans remain in aggregates. */
export function traceNameConditions(projectId: string, filters: Pick<GroupFilters, "fromMs" | "toMs" | "traceNames" | "excludedTraceNames">) {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(filters.fromMs / 1000)}) AND createdAt <= toDateTime(${Math.ceil(filters.toMs / 1000)})`;
  const conditions: string[] = [];
  for (const [names, operator] of [[filters.traceNames, "IN"], [filters.excludedTraceNames, "NOT IN"]] as const) {
    if (names?.length) conditions.push(`runId ${operator} (SELECT runId FROM spans WHERE ${scope} AND traceName IN (${names.map((name) => `'${sqlString(name)}'`).join(",")}))`);
  }
  return conditions;
}

function rangeScope(projectId: string, filters: Pick<GroupFilters, "fromMs" | "toMs">) {
  return `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(filters.fromMs / 1000)}) AND createdAt <= toDateTime(${Math.ceil(filters.toMs / 1000)})`;
}

type ScopeFilters = Pick<GroupFilters, "fromMs" | "toMs" | "query" | "environment" | "evals" | "traceNames" | "excludedTraceNames">;

/** Steps in range whose session or user id (filled in from their run) passes `identity`; by default, one is set. */
function groupSpans(projectId: string, kind: GroupKind, filters: ScopeFilters, identity?: string) {
  const { key, other } = KEYS[kind];
  const where = [rangeScope(projectId, filters)];
  if (kind === "session") where.push(...traceNameConditions(projectId, filters));
  if (filters.environment) where.push(`environment = '${sqlString(filters.environment)}'`);
  // Eval runs (the SDK runner marks their root step with metadata `eval`) would crowd out real conversations.
  // Only root steps carry the mark, which keeps the lookup small. Only an explicit `false` hides them, so a session opened directly still shows everything.
  if (kind === "session" && filters.evals === false) {
    where.push(`runId NOT IN (SELECT runId FROM spans WHERE ${rangeScope(projectId, filters)} AND parentSpanId = '' AND JSONHas(metadata, 'eval'))`);
  }
  const after = [identity ?? `${key} != ''`];
  if (filters.query) {
    const value = sqlString(filters.query);
    after.push(`(positionCaseInsensitive(${key}, '${value}') > 0 OR positionCaseInsensitive(${other}, '${value}') > 0)`);
  }
  return spansWithRunIdentity(where.join(" AND "), rangeScope(projectId, filters), after.join(" AND "));
}

function having(status: GroupFilters["status"]) {
  return status === "error" ? "HAVING failedRuns > 0" : status === "healthy" ? "HAVING failedRuns = 0" : "";
}

function failedCondition(projectId: string, filters: Pick<GroupFilters, "fromMs" | "toMs">) {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(filters.fromMs / 1000)}) AND createdAt <= toDateTime(${Math.ceil(filters.toMs / 1000)})`;
  return `runId IN (${failedRunIdsSql(scope, closedEarlierSql(`projectId = '${sqlString(projectId)}'`, filters.fromMs))})`;
}

function aggregate(kind: GroupKind, failed: string) {
  const { key, other } = KEYS[kind];
  return `
    ${key} AS id,
    uniqExact(runId) AS runs,
    count() AS spanCount,
    uniqExactIf(runId, ${failed}) AS failedRuns,
    sum(costUsd) AS totalCostUsd,
    ${UNKNOWN_COST_STEPS},
    sum(inputTokens) AS inputTokens,
    sum(outputTokens) AS outputTokens,
    min(createdAt) AS firstSeenAt,
    max(createdAt) AS lastSeenAt,
    dateDiff('second', min(createdAt), max(createdAt)) AS spanSeconds,
    uniqExactIf(${other}, ${other} != '') AS others,
    anyIf(${other}, ${other} != '') AS other,
    anyIf(environment, environment != '') AS firstEnvironment,
    argMaxIf(modelId, costUsd, modelId != '') AS topModel`;
}

function cleanRow(row: Record<string, unknown>): GroupRow {
  return {
    id: String(row.id ?? ""), runs: num(row.runs), spanCount: num(row.spanCount), failedRuns: num(row.failedRuns),
    totalCostUsd: num(row.totalCostUsd), unknownCostSteps: num(row.unknownCostSteps), inputTokens: num(row.inputTokens), outputTokens: num(row.outputTokens),
    firstSeenAt: String(row.firstSeenAt ?? ""), lastSeenAt: String(row.lastSeenAt ?? ""), spanSeconds: num(row.spanSeconds),
    others: num(row.others), other: String(row.other ?? ""), environment: String(row.firstEnvironment ?? ""), topModel: String(row.topModel ?? ""), labels: [],
  };
}

/** For each of these groups, whether each of its runs failed, in the order the runs started. */
async function runOutcomes(projectId: string, kind: GroupKind, filters: ScopeFilters, failed: string, ids: string[]) {
  const identity = `${KEYS[kind].key} IN (${ids.map((id) => `'${sqlString(id)}'`).join(",")})`;
  const rows = await tinybirdRows<{ id: string; outcomes: unknown[] }>(`
    SELECT id, arrayMap(run -> run.3, arraySort(groupArray((startedAt, runId, isFailed)))) AS outcomes
    FROM (SELECT ${KEYS[kind].key} AS id, runId, min(createdAt) AS startedAt, ${failed} AS isFailed
      FROM ${groupSpans(projectId, kind, filters, identity)} GROUP BY id, runId) AS groupRuns
    GROUP BY id`);
  return new Map(rows.map((row) => [String(row.id), (row.outcomes ?? []).map((value) => num(value) === 1)]));
}

/** One page of sessions or users, the totals over every match (not just the page), and the environments to filter by. */
export async function listGroups(projectId: string, kind: GroupKind, filters: GroupFilters) {
  const failed = failedCondition(projectId, filters);
  const grouped = `SELECT ${aggregate(kind, failed)} FROM ${groupSpans(projectId, kind, filters)} GROUP BY id ${having(filters.status)}`;
  const direction = filters.direction === "asc" ? "ASC" : "DESC";
  // The untagged row cannot match a text search or a status filter, so it only appears on the plain list.
  const wantsUntagged = kind === "user" && !filters.query && filters.status === "all";
  const [rows, stats, environments, untaggedRows] = await Promise.all([
    tinybirdRows<Record<string, unknown>>(`${grouped} ORDER BY ${SORT_COLUMN[filters.sort] ?? "lastSeenAt"} ${direction}, id LIMIT ${filters.pageSize} OFFSET ${filters.page * filters.pageSize}`),
    tinybirdRows<Record<string, unknown>>(`
      SELECT count() AS groups, sum(runs) AS sumRuns, sum(failedRuns) AS sumFailedRuns, countIf(failedRuns > 0) AS groupsWithErrors,
        sum(totalCostUsd) AS sumCostUsd, sum(unknownCostSteps) AS sumUnknownCostSteps, sum(inputTokens + outputTokens) AS sumTokens
      FROM (${grouped}) AS groupedRows`),
    // Environments inside the range, ignoring the environment filter itself so the choice never hides its alternatives.
    tinybirdRows<{ environment: string; groups: number }>(`
      SELECT environment, uniqExact(${KEYS[kind].key}) AS groups FROM ${groupSpans(projectId, kind, { ...filters, environment: undefined })}
      WHERE environment != ''
      GROUP BY environment ORDER BY groups DESC LIMIT 20`),
    wantsUntagged ? tinybirdRows<Record<string, unknown>>(`
      SELECT uniqExact(runId) AS untaggedRuns, uniqExactIf(runId, ${failed}) AS untaggedFailed, sum(costUsd) AS untaggedCost, countIf(${UNKNOWN_COST}) AS untaggedUnknown
      FROM ${groupSpans(projectId, kind, filters, "endUserId = ''")}`) : Promise.resolve([]),
  ]);
  const untaggedRow = untaggedRows[0];
  const untagged: UntaggedRuns | null = untaggedRow && num(untaggedRow.untaggedRuns) > 0
    ? { runs: num(untaggedRow.untaggedRuns), failedRuns: num(untaggedRow.untaggedFailed), totalCostUsd: num(untaggedRow.untaggedCost), unknownCostSteps: num(untaggedRow.untaggedUnknown) }
    : null;
  const first = stats[0] ?? {};
  const totals: GroupStats = {
    groups: num(first.groups), runs: num(first.sumRuns), failedRuns: num(first.sumFailedRuns),
    groupsWithErrors: num(first.groupsWithErrors), totalCostUsd: num(first.sumCostUsd), unknownCostSteps: num(first.sumUnknownCostSteps), tokens: num(first.sumTokens),
  };
  const page = rows.map(cleanRow);
  if (kind === "session" && page.length) {
    const outcomes = await runOutcomes(projectId, kind, filters, failed, page.map((row) => row.id));
    for (const row of page) row.outcomes = outcomes.get(row.id);
  }
  return { rows: page, total: totals.groups, stats: totals, untagged, environments: environments.map((item) => ({ value: item.environment, groups: num(item.groups) })), page: filters.page, pageSize: filters.pageSize };
}

const DETAIL_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

/** One session or user over the last 90 days, however it was reached (list row, shared link, typed URL). */
export async function groupDetail(projectId: string, kind: GroupKind, id: string, now = Date.now()) {
  const window = { fromMs: now - DETAIL_WINDOW_MS, toMs: now };
  const failed = failedCondition(projectId, window);
  const { key, other } = KEYS[kind];
  const match = `${key} = '${sqlString(id)}'`;
  const [rows, siblings] = await Promise.all([
    tinybirdRows<Record<string, unknown>>(`SELECT ${aggregate(kind, failed)} FROM ${groupSpans(projectId, kind, window, match)} GROUP BY id`),
    // A user's sessions, or a session's users, newest first.
    tinybirdRows<Record<string, unknown>>(`
      SELECT ${other} AS id, uniqExact(runId) AS runs, uniqExactIf(runId, ${failed}) AS failedRuns, sum(costUsd) AS totalCostUsd, ${UNKNOWN_COST_STEPS}, max(createdAt) AS lastSeenAt
      FROM ${groupSpans(projectId, kind, window, `${match} AND ${other} != ''`)} GROUP BY id ORDER BY lastSeenAt DESC LIMIT 25`),
  ]);
  const row = rows[0] ? cleanRow(rows[0]) : null;
  if (row && kind === "user") row.outcomes = (await runOutcomes(projectId, kind, window, failed, [id])).get(row.id);
  return {
    row,
    siblings: siblings.map((item) => ({ id: String(item.id ?? ""), runs: num(item.runs), failedRuns: num(item.failedRuns), totalCostUsd: num(item.totalCostUsd), unknownCostSteps: num(item.unknownCostSteps), lastSeenAt: String(item.lastSeenAt ?? "") })),
  };
}
