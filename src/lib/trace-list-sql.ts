/**
 * Lean SQL for the trace list. A "lean" trace row reads only numeric and time columns, so a query over thousands of
 * runs never loads the large input/output/metadata text of every step. The text columns are read later, for the
 * runs on the visible page only. No imports from the app, so Node can test it on its own.
 */

/**
 * A step ingest marked as having no usable cost: no price is known for its model, or the sent cost was not a number.
 * Its stored 0 is unknown, not free. A real $0 (a local model, a saved price of 0) carries no mark. The cost is checked
 * first so the metadata of steps with a cost is not parsed, by its table name because queries also call their sum costUsd.
 * Token totals on a step that is not a model call and names no model repeat its child calls: older runs hold a mark there
 * that is left out. `unknownCostStep` in tracing/format.ts is the same rule for one step.
 */
export const UNKNOWN_COST = `(spans.costUsd = 0 AND NOT (spans.modelId = '' AND spans.spanType != 'llm_call' AND spans.inputTokens + spans.outputTokens > 0) AND JSONExtractString(metadata, 'costSource') = 'none')`;
/** Added next to every summed cost, so the page can say when the sum is only the known part. */
export const UNKNOWN_COST_STEPS = `countIf(${UNKNOWN_COST}) AS unknownCostSteps`;

/** Where a chat's message list sits in a stored input: the input itself, a field of it, or the first argument of the traced function. */
const MESSAGE_LISTS = ["", ", 'messages'", ", 'prompt'", ", 'contents'", ", 'input'", ", 1", ", 1, 'messages'", ", 'args', 1", ", 'args', 1, 'messages'", ", 'kwargs', 'messages'"];
/** The text of one message, from `content` or `parts`: a string, or its text parts joined. Images, files and tool results have no text. */
const MESSAGE_TEXT = `if(JSONType(m, 'content') = 'String', JSONExtractString(m, 'content'), arrayStringConcat(arrayFilter(t -> t != '', arrayMap(p -> if(JSONType(p) = 'String', JSONExtractString(p), JSONExtractString(p, 'text')), arrayConcat(JSONExtractArrayRaw(m, 'content'), JSONExtractArrayRaw(m, 'parts')))), '\\n'))`;
const TOOL_RESULTS_ONLY = `(notEmpty(JSONExtractArrayRaw(m, 'content')) AND arrayAll(p -> JSONExtractString(p, 'type') = 'tool_result', JSONExtractArrayRaw(m, 'content')))`;
const FROM_USER = `(lowerUTF8(JSONExtractString(m, 'role')) IN ('user', 'human') OR JSONExtractString(m, 'type') = 'human')`;
const FROM_MODEL = `(lowerUTF8(JSONExtractString(m, 'role')) NOT IN ('', 'user', 'human', 'system', 'developer', 'tool', 'function') OR JSONExtractString(m, 'type') = 'ai')`;
const CALLS_TOOL = `(notEmpty(JSONExtractArrayRaw(m, 'tool_calls')) OR arrayExists(p -> JSONExtractString(p, 'type') IN ('tool_use', 'tool-call') OR JSONHas(p, 'functionCall'), arrayConcat(JSONExtractArrayRaw(m, 'content'), JSONExtractArrayRaw(m, 'parts'))))`;
/** An argument that is a plain text, which can be the new question next to an older chat. */
const HAS_TEXT_ARGUMENT = `arrayExists(kv -> startsWith(kv.2, '"') AND kv.2 != '""', arrayConcat(JSONExtractKeysAndValuesRaw(j), JSONExtractKeysAndValuesRaw(j, 'kwargs')))`;
/**
 * The newest message a user wrote in a stored chat, or the payload itself when it is no chat or that message has no text
 * to show (only an image, a payload the SDK cut short, or history that ends on an answer). An older message is never shown in its place.
 * `ownArguments` says the payload holds the arguments of the person's own function: with a text among them, the chat may be history.
 */
export function latestUserTextSql(payload: string, ownArguments: string) {
  const lists = MESSAGE_LISTS.map((path) => `JSONExtractArrayRaw(j${path})`).join(", ");
  const chat = `arrayFirst(l -> notEmpty(l) AND arrayAll(m -> JSONExtractString(m, 'role') != '' OR JSONExtractString(m, 'type') IN ('human', 'ai', 'system', 'tool'), l), [${lists}])`;
  // The last turn that holds text or comes from the user. A chat that ends on an answer is history, passed next to a new question.
  const last = `arrayLast(m -> ${FROM_USER} AND NOT ${TOOL_RESULTS_ONLY} OR ${FROM_MODEL} AND ${MESSAGE_TEXT} != '' AND NOT ${CALLS_TOOL}, ${chat})`;
  const newest = `arrayFirst(m -> ${FROM_USER}, [${last}])`;
  const text = `arrayMap(m -> ${MESSAGE_TEXT}, [${newest}])[1]`;
  return `arrayMap((j, own) -> if(NOT match(j, '^\\\\s*[\\\\[{]') OR own AND ${HAS_TEXT_ARGUMENT} OR NOT match(${text} AS found, '\\\\S'), j, found), [${payload}], [${ownArguments}])[1]`;
}

/** A step that failed; the same rule as a trace's errorCount. */
export const IS_ERROR = `(spanType = 'error' OR errorType != '')`;
export const DURATION_EXPR = `if(countIf(parentSpanId = '') > 0, maxIf(latencyMs, parentSpanId = ''), greatest(dateDiff('millisecond', min(createdAt), max(createdAt)), max(latencyMs)))`;
/**
 * Failed steps in a run, counting each failure once. When a step fails, the error also marks every step above it
 * (up to the run itself) as failed, so a failed step whose own child failed is the same failure and is not counted.
 */
export const ERROR_COUNT_EXPR = `arrayCount(id -> NOT has(groupArrayIf(parentSpanId, ${IS_ERROR}), id), groupArrayIf(spanId, ${IS_ERROR}))`;
/**
 * The run's closing step that ends last is run_end, not error. Part of `gotPast` in runState, for queries that already know the run hit an error.
 * createdAt is stored in whole seconds, so the root of an OpenTelemetry run can seem to end up to a second before a step
 * inside it. That root gets the second back.
 */
export const ENDED_WITH_RUN_END = `(argMaxIf(spanType, toUnixTimestamp(createdAt) * 1000 + latencyMs + if(parentSpanId = '' AND startsWith(runId, 'otel_'), 1000, 0), spanType IN ('run_end', 'error')) = 'run_end')`;
const END_MS = `(toUnixTimestamp(createdAt) * 1000 + latencyMs)`;
/**
 * A step that ends its run: run_end, or an error step. OpenTelemetry stores any failed step as an error step, so one
 * inside a run (it has a parent and OpenTelemetry's 16-digit hex id) does not end it.
 */
export const CLOSES_RUN = `(spanType = 'run_end' OR (spanType = 'error' AND NOT (parentSpanId != '' AND match(spanId, '^[0-9a-fA-F]{16}$'))))`;
/** The SDK's note that a step started and has not finished. It is no step of its own, so it is not counted as one. */
const IS_NOTE = `(spanType = 'unfinished' AND endsWith(spanId, ':unfinished'))`;
export const STEP_COUNT = `countIf(NOT ${IS_NOTE})`;
/** `where` without the notes of steps that finished after all, for pages that list or count steps. */
export const withoutFinishedNotesSql = (where: string) => `${where} AND NOT (${IS_NOTE} AND (runId, spanId) IN (
  SELECT runId, concat(spanId, ':unfinished') FROM spans WHERE ${where} AND runId IN (SELECT runId FROM spans WHERE ${where} AND ${IS_NOTE})))`;
/** Nothing ended in the five minutes before `now`. An end far in the future is a wrong clock and does not keep a run open. */
const quietSql = (now: string) => `(countIf(${END_MS} BETWEEN (${now} - 300) * 1000 AND (${now} + 300) * 1000) = 0)`;
/** Longest run whose end is still found when it started before the time range of a query. */
const EARLIER_START_SECONDS = 86_400;
/**
 * A step is stored at the time it started, so a time range can hold the steps of a run while the step that ended it,
 * which started before the range, is left out. This gives those runs with how they ended: `run_end`, `error`, or `root`
 * for an outermost step of another type. `project` limits the steps to one or more projects.
 */
export function closedEarlierSql(project: string, fromMs: number) {
  const from = Math.floor(fromMs / 1000);
  return `(SELECT runId, argMax(if(${CLOSES_RUN}, spanType, 'root'), tuple(${CLOSES_RUN}, ${END_MS})) FROM spans
    WHERE ${project} AND createdAt >= toDateTime(${Math.max(0, from - EARLIER_START_SECONDS)}) AND createdAt < toDateTime(${from})
      AND (${CLOSES_RUN} OR parentSpanId = '') AND ${END_MS} >= ${from * 1000} GROUP BY runId)`;
}

/**
 * How a run stands. A query over a time range passes `closedEarlier` (closedEarlierSql); one that reads every step of its
 * runs leaves it out. `nowMs` asks how the run stood at that time.
 *
 * `running`: no closing step yet, and heard from in the last five minutes. A step is stored when it ends, so a stored step
 * without a parent means the outermost work is over: a single model call outside an agent is never shown as running. The
 * SDK setup check and the onboarding connection test are not either.
 *
 * `gotPast`: the run got past its errors. Its closing step that ends last is run_end, or it never sent one and a step that
 * went well ended after the last failed one. Starts are stored in whole seconds, so ends less than a second apart cannot be
 * ordered and the run then counts as failed. A quiet OpenTelemetry run with an error step stays failed, as in its stored run summary.
 */
export function runState({ closedEarlier, nowMs }: { closedEarlier?: string; nowMs?: number } = {}) {
  const now = nowMs === undefined ? "toUnixTimestamp(now())" : String(Math.floor(nowMs / 1000));
  const earlier = (...ends: string[]) => ends.map((end) => `(runId, '${end}') IN ${closedEarlier}`).join(" OR ");
  const over = closedEarlier ? `(${earlier("run_end", "error", "root")})` : "0";
  const open = `countIf(${CLOSES_RUN}) = 0 AND countIf(parentSpanId = '') = 0 AND NOT ${over}`;
  const wentOn = `countIf(spanType IN ('run_end', 'error')) = 0${closedEarlier ? ` AND NOT (${earlier("error")})` : ""} AND maxIf(${END_MS}, NOT ${IS_ERROR} AND NOT timedOut AND NOT ${IS_NOTE}) >= maxIf(${END_MS}, ${IS_ERROR} OR timedOut) + 1000`;
  return {
    running: `(${open} AND NOT ${quietSql(now)} AND NOT startsWith(runId, 'doctor_') AND NOT startsWith(runId, 'onboarding-'))`,
    gotPast: `(${ENDED_WITH_RUN_END}${closedEarlier ? ` OR (countIf(${CLOSES_RUN}) = 0 AND ${earlier("run_end")})` : ""} OR (${wentOn}))`,
    /** Went quiet with a step still open: the SDK said so, and it always sends how a run ends. Killed, or stuck for good. */
    unfinished: `(${open} AND ${quietSql(now)} AND countIf(${IS_NOTE}) > 0)`,
    /** Ended by a step before the range. */
    over,
  };
}
/**
 * How a run stands, for any query with one row per run; FAILED_RUN reads these columns. A run is running, failed or
 * recovered, never two of them. Without a closing step nothing proves that a quiet run is over: it may be slow or waiting for a person.
 */
export function runOutcomeSql(closedEarlier?: string) {
  const { running, gotPast, unfinished } = runState({ closedEarlier });
  return `${ERROR_COUNT_EXPR} AS errorCount, ${running} AS running, ${unfinished} AS unfinished, (${ERROR_COUNT_EXPR} > 0 AND NOT ${running} AND ${gotPast}) AS recovered`;
}
/** Over lean rows: a run that ended failed. Running and recovered runs keep their error count but are not failures. */
export const FAILED_RUN = `(errorCount > 0 AND NOT recovered AND NOT running)`;

/** Run ids with a terminal failure in the supplied project and time scope. */
export function failedRunIdsSql(scope: string, closedEarlier: string) {
  return `SELECT runId FROM (
    SELECT runId, ${runOutcomeSql(closedEarlier)}
    FROM spans WHERE ${scope} AND runId IN (SELECT runId FROM spans WHERE ${scope} AND ${IS_ERROR}) GROUP BY runId
  ) AS runOutcomes WHERE ${FAILED_RUN}`;
}

/**
 * Side calls an app makes next to the real work, such as writing a chat title. They must not be shown as what the
 * user asked. Matches the start of the prompt (case-insensitive) and works in both ClickHouse (RE2) and JavaScript.
 */
export const INTERNAL_PROMPT_PATTERN = "(generate|write|create|come up with|suggest) (a |an |the )?(short |concise |brief |catchy )?((chat|conversation|thread) (title|name)|title)\\b|(title|name) (for|of) (this|the) (chat|conversation|thread)|summari[sz]e (this|the) (chat|conversation) (in|into|as) (a )?(few|\\d+|short)";
/** A step the app marked as internal in its metadata, or whose prompt looks like a side call. */
export const INTERNAL_CALL = `(JSONExtractBool(metadata, 'internal') OR match(lower(substring(input, 1, 400)), '${INTERNAL_PROMPT_PATTERN.replace(/\\/g, "\\\\")}'))`;

/** Metadata key that keeps the milliseconds of a step's start, because the spans table stores createdAt in whole seconds. */
export const START_MS = "uncoil.start_ms";
/** Milliseconds within the second; 0 for steps stored without them. Reads the metadata column, so keep it out of lean queries. */
export const START_MS_EXPR = `JSONExtractUInt(metadata, '${START_MS}')`;
/** Sort key that puts a run's steps in the order they started. */
export const STEP_ORDER = `tuple(createdAt, ${START_MS_EXPR}, spanId)`;
/**
 * A run's name: its first step's, with the step that holds the others first. Start times are whole seconds, so a step
 * that begins right after the run would otherwise lend it its name in some reads and not in others.
 */
export const RUN_NAME = "argMinIf(traceName, tuple(parentSpanId != '', createdAt, spanId), traceName != '')";

/**
 * The spans that match `where`, each stored step once. The same span can be stored twice: the SDKs resend spans
 * they kept on disk after a crash, and a queue retry can repeat an insert that already landed. Ingest skips a span it
 * saw in the last day, but not while Redis is down, so cost, token and step totals read one copy. The identity is the
 * one the ingest check uses. The result is named spans, so columns written as spans.modelId still resolve.
 * `columns` can add a value worked out per step, so a long text column does not have to travel further than this query.
 */
export function uniqueSpans(where: string, columns = "*") {
  return `(SELECT ${columns} FROM spans WHERE ${where} LIMIT 1 BY runId, spanId, streamSequence, createdAt) AS spans`;
}

/** Parents followed above one step. Deeper nesting keeps the cost on the nearest ones. */
const MAX_INSIDE_DEPTH = 20;

/**
 * What the steps inside each named step cost, added up per name over every run. A step counts once per name, however many
 * steps of that name are around it, and not for its own name. A run's first step holds the whole run and a step with its
 * own cost shows that one, so both are left out. Costs are grouped by parent before the walk up, to keep it small.
 */
export function insideCostSql(where: string) {
  const steps = `spans WHERE ${where} AND parentSpanId != ''`;
  return `WITH RECURSIVE
    parents AS (SELECT DISTINCT runId, spanId, parentSpanId, toolName, costUsd FROM ${steps} AND spanId IN (SELECT parentSpanId FROM ${steps})),
    walk AS (
      SELECT runId, parentSpanId AS origin, parentSpanId AS up, toolName AS own, sum(costUsd) AS cost, countIf(${UNKNOWN_COST}) AS unknownSteps, 1 AS depth
      FROM ${uniqueSpans(where)} WHERE parentSpanId != '' AND (spans.costUsd > 0 OR ${UNKNOWN_COST}) GROUP BY runId, origin, own
      UNION ALL
      SELECT w.runId, w.origin, p.parentSpanId, w.own, w.cost, w.unknownSteps, w.depth + 1 FROM walk AS w JOIN parents AS p ON p.runId = w.runId AND p.spanId = w.up WHERE w.depth < ${MAX_INSIDE_DEPTH})
    SELECT key, sum(cost) AS insideUsd, sum(unknownSteps) AS insideUnknownSteps FROM (
      SELECT DISTINCT w.runId, w.origin, w.own, w.cost AS cost, w.unknownSteps AS unknownSteps, p.toolName AS key
      FROM walk AS w JOIN parents AS p ON p.runId = w.runId AND p.spanId = w.up WHERE p.toolName != '' AND p.toolName != w.own AND p.costUsd = 0
    ) GROUP BY key ORDER BY insideUsd DESC LIMIT 1000`;
}

/**
 * Like uniqueSpans, but a step with no end user or session id takes its run's. Apps often set them on the run's
 * first step only (OpenTelemetry's enduser.id is usually on the root span), and a user's or session's cost must still
 * include the model and tool calls under it. `runScope` picks the steps the run's ids are read from; `filter` applies
 * after the ids are filled in.
 */
export function spansWithRunIdentity(where: string, runScope: string, filter = "1") {
  return `(SELECT * FROM (
    SELECT * REPLACE (if(endUserId != '', endUserId, runIdentity.runUser) AS endUserId, if(sessionId != '', sessionId, runIdentity.runSession) AS sessionId)
    FROM ${uniqueSpans(where)}
    LEFT JOIN (SELECT runId, argMinIf(endUserId, createdAt, endUserId != '') AS runUser, argMinIf(sessionId, createdAt, sessionId != '') AS runSession FROM spans WHERE ${runScope} GROUP BY runId) AS runIdentity USING runId
  ) WHERE ${filter}) AS spans`;
}

/** One row per run with only the cheap columns: enough for sorting, HAVING filters, totals and the chart. */
export const leanAggregate = (closedEarlier?: string) => `
  runId,
  min(createdAt) AS startedAt,
  max(createdAt) AS lastSeenAt,
  ${DURATION_EXPR} AS durationMs,
  ${STEP_COUNT} AS spanCount,
  ${runOutcomeSql(closedEarlier)},
  sum(costUsd) AS totalCostUsd,
  sum(inputTokens) AS inputTokens,
  sum(outputTokens) AS outputTokens`;

/** Sort columns that the lean row can answer. Anything else (names, previews, models) sorts on the full row. */
export const LEAN_SORT_IDS = new Set(["startedAt", "lastSeen", "status", "traceId", "latency", "steps", "cost", "tokens", "inputTokens", "outputTokens", "errors"]);

export function isLeanSort(sortId: string) {
  return LEAN_SORT_IDS.has(sortId);
}

/** Step 1 of the list: the run ids of one page, ordered, from lean rows. */
export function leanPageSql(args: { where: string; having: string; closedEarlier?: string; sortColumn: string; direction: "ASC" | "DESC"; pageSize: number; page: number }) {
  return `SELECT runId FROM (SELECT ${leanAggregate(args.closedEarlier)} FROM ${uniqueSpans(args.where)} GROUP BY runId ${args.having})
    ORDER BY ${args.sortColumn} ${args.direction}, runId LIMIT ${args.pageSize} OFFSET ${args.page * args.pageSize}`;
}

/** The number of matching runs. Without HAVING filters a plain distinct count is enough and reads one column. */
export function leanCountSql(args: { where: string; having: string; closedEarlier?: string }) {
  return args.having
    ? `SELECT count() AS total FROM (SELECT ${leanAggregate(args.closedEarlier)} FROM ${uniqueSpans(args.where)} GROUP BY runId ${args.having})`
    : `SELECT uniqExact(runId) AS total FROM spans WHERE ${args.where}`;
}

/** Step 2 of the list: full rows (previews, tags, model) for the page's runs only. */
export function pageRowsSql(args: { aggregate: string; where: string; runIds: string[]; quote: (value: string) => string }) {
  const ids = args.runIds.map((id) => `'${args.quote(id)}'`).join(",");
  return `SELECT ${args.aggregate} FROM ${uniqueSpans(`${args.where} AND runId IN (${ids})`)} GROUP BY runId`;
}

/** Puts hydrated rows back into the order the lean query chose. */
export function inPageOrder<T extends { runId: string }>(runIds: string[], rows: T[]) {
  const byRun = new Map(rows.map((row) => [row.runId, row]));
  return runIds.flatMap((id) => { const row = byRun.get(id); return row ? [row] : []; });
}

/** Join only failed steps to their own run. A propagated error must not become another group. */
export function errorStepsSql(scope: string, where: string, having: string, closedEarlier?: string) {
  // A span stored twice (an SDK resend) is one failure.
  return `FROM ${uniqueSpans(`${scope} AND ${IS_ERROR}`)} INNER JOIN (
    SELECT runId, groupArrayIf(parentSpanId, ${IS_ERROR}) AS failedParents,
      ${runOutcomeSql(closedEarlier)}, recovered AS runRecovered, running AS runRunning,
      ${DURATION_EXPR} AS durationMs, sum(costUsd) AS totalCostUsd,
      sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens
    FROM ${uniqueSpans(`${where} AND runId IN (SELECT runId FROM spans WHERE ${scope} AND ${IS_ERROR})`)} GROUP BY runId
    ${having ? having + " AND" : "HAVING"} errorCount > 0
  ) AS failedRuns USING (runId)
  WHERE ${scope} AND ${IS_ERROR} AND NOT has(failedParents, spanId)`;
}
