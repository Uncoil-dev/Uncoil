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
 * The run's closing step that ends last is run_end, not error. Part of RECOVERED_EXPR, for queries that already know the run hit an error.
 * createdAt is stored in whole seconds, so the root of an OpenTelemetry run can seem to end up to a second before a step
 * inside it. That root gets the second back.
 */
export const ENDED_WITH_RUN_END = `(argMaxIf(spanType, toUnixTimestamp(createdAt) * 1000 + latencyMs + if(parentSpanId = '' AND startsWith(runId, 'otel_'), 1000, 0), spanType IN ('run_end', 'error')) = 'run_end')`;
/**
 * A run that hit errors but whose closing step that ends last is run_end: a retry saved it. This is the same rule
 * as the stored run summary, so the trace list and the run page agree. A run with no closing step yet stays failed.
 */
export const RECOVERED_EXPR = `(${ERROR_COUNT_EXPR} > 0 AND ${ENDED_WITH_RUN_END})`;
/** Over lean rows: a run that ended failed. Recovered runs keep their error count but are not failures. */
export const FAILED_RUN = `(errorCount > 0 AND NOT recovered)`;

/** Run ids with a terminal failure in the supplied project and time scope. `finished` also leaves out runs that are still going. */
export function failedRunIdsSql(scope: string, finished?: string) {
  return `SELECT runId FROM (
    SELECT runId, ${ERROR_COUNT_EXPR} AS errorCount, ${RECOVERED_EXPR} AS recovered
    FROM spans WHERE ${scope} GROUP BY runId${finished ? ` HAVING ${finished}` : ""}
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
export const LEAN_AGGREGATE = `
  runId,
  min(createdAt) AS startedAt,
  max(createdAt) AS lastSeenAt,
  ${DURATION_EXPR} AS durationMs,
  count() AS spanCount,
  ${ERROR_COUNT_EXPR} AS errorCount,
  ${RECOVERED_EXPR} AS recovered,
  sum(costUsd) AS totalCostUsd,
  sum(inputTokens) AS inputTokens,
  sum(outputTokens) AS outputTokens`;

/** Sort columns that the lean row can answer. Anything else (names, previews, models) sorts on the full row. */
export const LEAN_SORT_IDS = new Set(["startedAt", "lastSeen", "status", "traceId", "latency", "steps", "cost", "tokens", "inputTokens", "outputTokens", "errors"]);

export function isLeanSort(sortId: string) {
  return LEAN_SORT_IDS.has(sortId);
}

/** Step 1 of the list: the run ids of one page, ordered, from lean rows. */
export function leanPageSql(args: { where: string; having: string; sortColumn: string; direction: "ASC" | "DESC"; pageSize: number; page: number }) {
  return `SELECT runId FROM (SELECT ${LEAN_AGGREGATE} FROM ${uniqueSpans(args.where)} GROUP BY runId ${args.having})
    ORDER BY ${args.sortColumn} ${args.direction}, runId LIMIT ${args.pageSize} OFFSET ${args.page * args.pageSize}`;
}

/** The number of matching runs. Without HAVING filters a plain distinct count is enough and reads one column. */
export function leanCountSql(args: { where: string; having: string }) {
  return args.having
    ? `SELECT count() AS total FROM (SELECT ${LEAN_AGGREGATE} FROM ${uniqueSpans(args.where)} GROUP BY runId ${args.having})`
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
export function errorStepsSql(scope: string, where: string, having: string) {
  // A span stored twice (an SDK resend) is one failure.
  return `FROM ${uniqueSpans(`${scope} AND ${IS_ERROR}`)} INNER JOIN (
    SELECT runId, groupArrayIf(parentSpanId, ${IS_ERROR}) AS failedParents,
      ${RECOVERED_EXPR} AS runRecovered, ${ERROR_COUNT_EXPR} AS errorCount,
      ${DURATION_EXPR} AS durationMs, sum(costUsd) AS totalCostUsd,
      sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens
    FROM ${uniqueSpans(where)} GROUP BY runId
    ${having ? having + " AND" : "HAVING"} errorCount > 0
  ) AS failedRuns USING (runId)
  WHERE ${scope} AND ${IS_ERROR} AND NOT has(failedParents, spanId)`;
}
