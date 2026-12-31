import { SAMPLE_ENVIRONMENT, SAMPLE_RUN_PREFIX, SAMPLE_TAG } from "./demo/sample-markers";
import { releaseFieldsFromRow } from "./error-group-release";
import { validTraceSort, TRACE_SORT_FIELDS } from "./trace-sort";
import { AGENT_TABLE_LIMIT, type AgentRow } from "./agent-table";
import { DURATION_EXPR, ERROR_COUNT_EXPR, FAILED_RUN, INTERNAL_CALL, IS_ERROR, CLOSES_RUN, closedEarlierSql, leanAggregate, runOutcomeSql, runState, STEP_COUNT, withoutFinishedNotesSql, UNKNOWN_COST, UNKNOWN_COST_STEPS, failedRunIdsSql, errorStepsSql, inPageOrder, isLeanSort, leanCountSql, leanPageSql, pageRowsSql, spansWithRunIdentity, insideCostSql, uniqueSpans } from "./trace-list-sql";
export { IS_ERROR };
import { TYPE_ALIASES } from "@/components/dashboard/tracing/format";
import { flowGraph, collapseFlowReturns, flowPairId, median, type FlowEdge, type FlowStep } from "./trace-flow";
import { latestUserTextSql, RUN_NAME, START_MS, START_MS_EXPR, STEP_ORDER } from "./trace-list-sql";
import { createHash } from "node:crypto";
import { getJsonCache, setJsonCache } from "./redis-cache";
import { TRACE_ID_KEY } from "./otel-agent-usage";
import { withoutFinishedNotes } from "./ingest-payload";
import { topicRunIds } from "./trace-topics";
import { dropCutWords, readableError, shortError } from "./readable-error";
import { CALL_ENDING, TOLD_IT_WORKED } from "./voice-calls/call-ending.ts";
import { unresolvedGroupCondition, type ResolvedAtBySignature } from "./error-group-resolution";
import type { RunLabelRow } from "./run-labels";
import { isFailed } from "./trace-diff";
/**
 * ClickHouse query client (the file name is historical).
 * All span analytics queries go through here — never Convex.
 */

// Span analytics live in self-hosted ClickHouse. CLICKHOUSE_URL is required.
const CLICKHOUSE_URL = process.env.CLICKHOUSE_URL?.replace(/\/$/, "");
// Anything that is not the live site (local dev, PR previews) reads the sample database,
// whatever CLICKHOUSE_DATABASE says, so a preview can never touch live traces.
const IS_PREVIEW_RUNTIME = process.env.NODE_ENV !== "production" || process.env.UNCOIL_PREVIEW === "1" || /\.preview\.uncoil\.dev/.test(process.env.COOLIFY_FQDN ?? "");
const CLICKHOUSE_DATABASE = IS_PREVIEW_RUNTIME ? "uncoil_preview" : (process.env.CLICKHOUSE_DATABASE ?? "uncoil");

export function analyticsBackend() {
  return "clickhouse" as const;
}

function requireClickhouseUrl() {
  if (!CLICKHOUSE_URL) throw new Error("CLICKHOUSE_URL is not set");
  return CLICKHOUSE_URL;
}

function clickhouseHeaders() {
  const user = process.env.CLICKHOUSE_USER;
  const password = process.env.CLICKHOUSE_PASSWORD;
  if (!user || !password) throw new Error("CLICKHOUSE_USER and CLICKHOUSE_PASSWORD must be set");
  return { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}` };
}

/** Runs one read query and returns the raw response; the body is `{ data: [...] }`  */
function analyticsSql(sql: string, init: { signal?: AbortSignal; format?: "JSON" | "JSONEachRow"; settings?: Record<string, string> } = {}) {
  const params = new URLSearchParams({ database: CLICKHOUSE_DATABASE, output_format_json_quote_64bit_integers: "1", ...init.settings });
  return fetch(`${requireClickhouseUrl()}/?${params}`, {
    method: "POST", headers: clickhouseHeaders(), body: `${sql.trimEnd()}\nFORMAT ${init.format ?? "JSON"}`, cache: "no-store", signal: init.signal,
  });
}

/** ClickHouse answers an insert with an empty body. */
async function insertResult(res: Response) {
  const text = await res.text();
  return text ? (JSON.parse(text) as unknown) : { ok: true };
}

/** Appends newline-delimited JSON rows to a table (ClickHouse INSERT). */
function analyticsInsert(table: "spans" | "evaluation_scores" | "run_labels", ndjson: string) {
  const params = new URLSearchParams({
    database: CLICKHOUSE_DATABASE, query: `INSERT INTO ${table} FORMAT JSONEachRow`,
    date_time_input_format: "best_effort", input_format_skip_unknown_fields: "1",
  });
  return fetch(`${requireClickhouseUrl()}/?${params}`, { method: "POST", headers: clickhouseHeaders(), body: ndjson });
}

/** Same layout as clickhouse/run_labels.sql (a test keeps them in step). The table is new and additive, so the app creates it. */
export const RUN_LABELS_DDL = [
  "CREATE TABLE IF NOT EXISTS run_labels",
  "(",
  "    `projectId` String,",
  "    `runId` String,",
  "    `createdAt` DateTime,",
  "    `environment` String DEFAULT '',",
  "    `release` String DEFAULT '',",
  "    `endUserId` String DEFAULT '',",
  "    `sessionId` String DEFAULT '',",
  "    `status` LowCardinality(String),",
  "    `failureType` LowCardinality(String) DEFAULT '',",
  "    `failureSource` LowCardinality(String) DEFAULT 'rules',",
  "    `evidenceSpanId` String DEFAULT '',",
  "    `evidence` String DEFAULT '',",
  "    `frustrated` UInt8 DEFAULT 0,",
  "    `replied` UInt8 DEFAULT 0,",
  "    `costUsd` Float64 DEFAULT 0,",
  "    `wastedAfterFailureUsd` Float64 DEFAULT 0,",
  "    `timeToFailMs` UInt32 DEFAULT 0,",
  "    `classifierVersion` UInt16 DEFAULT 1,",
  "    `steps` UInt32 DEFAULT 0,",
  "    `updatedAt` DateTime DEFAULT now()",
  ")",
  "ENGINE = ReplacingMergeTree(updatedAt)",
  "PARTITION BY toYYYYMM(createdAt)",
  "ORDER BY (projectId, runId)",
  "TTL createdAt + toIntervalDay(365)",
].join("\n");

/** Adds the step count to a table created before it existed. Its old rows read 0 steps, so every run in them is labelled once more. */
export const RUN_LABELS_ADD_STEPS = "ALTER TABLE run_labels ADD COLUMN IF NOT EXISTS `steps` UInt32 DEFAULT 0 AFTER `classifierVersion`";

/** Creates the run_labels table, or the column an older one lacks; does nothing when both exist. */
export async function ensureRunLabelsTable() {
  for (const body of [RUN_LABELS_DDL, RUN_LABELS_ADD_STEPS]) {
    const res = await fetch(`${requireClickhouseUrl()}/?${new URLSearchParams({ database: CLICKHOUSE_DATABASE })}`, {
      method: "POST", headers: clickhouseHeaders(), body, cache: "no-store",
    });
    if (!res.ok) throw new Error(`Could not create run_labels: ${res.status}`);
  }
}

/** A delete from run_labels before the table exists has nothing to remove, so it counts as done. */
async function missingLabelsTable(table: string, res: Response) {
  return table === "run_labels" && /UNKNOWN_TABLE/.test(await res.text().catch(() => ""));
}

/** Saves failure labels for finished runs in one insert. A later row for the same run replaces the earlier one. */
export async function insertRunLabels(rows: readonly RunLabelRow[]) {
  if (!rows.length) return;
  // ClickHouse refuses the whole insert over one lone surrogate (half an emoji), so those are replaced.
  const wellFormed = (_key: string, value: unknown) => (typeof value === "string" ? value.replace(/[\uD800-\uDFFF]/gu, "\uFFFD") : value);
  const res = await analyticsInsert("run_labels", rows.map((row) => JSON.stringify(row, wellFormed)).join("\n"));
  if (!res.ok) throw new Error(`Could not save run labels: ${res.status}`);
}

export type AiLabel = { runId: string; evidence: string; evidenceSpanId: string };

/** The runs among these that an AI check labelled, with what it said. */
export async function aiRunLabels(projectId: string, runIds: readonly string[]) {
  if (!runIds.length) return [];
  const ids = runIds.map((runId) => `'${sqlString(runId)}'`).join(", ");
  return tinybirdRows<AiLabel>(`SELECT runId, argMax(evidence, updatedAt) AS evidence, argMax(evidenceSpanId, updatedAt) AS evidenceSpanId FROM run_labels WHERE projectId = '${sqlString(projectId)}' AND runId IN (${ids}) AND failureSource = 'ai_check' GROUP BY runId`);
}

/** Stored rows of one run, counted the way the labelling job counts them. */
export async function storedStepCount(projectId: string, runId: string) {
  const [row] = await tinybirdRows<{ steps: string | number }>(`SELECT count() AS steps FROM spans WHERE projectId = '${sqlString(projectId)}' AND runId = '${sqlString(runId)}'`);
  return Number(row?.steps ?? 0);
}

export async function checkTinybirdHealth() {
  const response = await analyticsSql("SELECT 1 AS healthy", { signal: AbortSignal.timeout(4_000) });
  if (!response.ok) throw new Error(`ClickHouse returned ${response.status}`);
}

export function sqlString(value: string) {
  // ClickHouse string literals treat backslash as an escape character, so escape it before quotes.
  return value.replace(/\\/g, "\\\\").replace(/'/g, "''");
}

/** Whole number of days clamped to 1..maxDays; non-finite input falls back to the default. */
export function clampDays(days: number, fallback = 30, maxDays = 365) {
  const whole = Number.isFinite(days) ? Math.floor(days) : fallback;
  return Math.min(Math.max(whole, 1), maxDays);
}

// The spans table stores DateTime at second precision. Keep the fractional part (START_MS)
// alongside the row so two steps in one second can still be read in start order.
function encodeSpan(span: Parameters<typeof ingestSpan>[0]) {
  const ms = new Date(span.createdAt).getUTCMilliseconds();
  if (!ms && !Object.hasOwn(span.metadata ?? {}, START_MS)) return JSON.stringify(span);
  return JSON.stringify({ ...span, metadata: { ...span.metadata, [START_MS]: ms || undefined } });
}

function restorePrecision(span: SpanRow): SpanRow {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(span.createdAt)) return span;
  const raw: unknown = span.metadata;
  if (typeof raw === "string" && !raw.includes(START_MS)) return span;
  try {
    const meta = typeof raw === "string" ? JSON.parse(raw) : raw;
    const ms = meta?.[START_MS];
    if (!Number.isInteger(ms) || ms < 1 || ms > 999) return span;
    const metadata = { ...meta };
    delete metadata[START_MS];
    return {
      ...span, createdAt: span.createdAt + "." + String(ms).padStart(3, "0"),
      metadata: typeof raw === "string" ? JSON.stringify(metadata) : metadata,
    };
  } catch {
    return span;
  }
}

/**
 * Ingest a single span row into the ClickHouse `spans` table.
 */
export async function ingestSpan(span: {
  spanId: string;
  runId: string;
  projectId: string;
  spanType: string;
  input: string;
  output: string;
  attachments: string;
  latencyMs: number;
  costUsd: number;
  modelId: string;
  toolName: string;
  parentSpanId: string;
  metadata: Record<string, unknown>;
  sessionId: string;
  endUserId: string;
  environment: string;
  release: string;
  tags: string[];
  traceName: string;
  inputTokens: number;
  outputTokens: number;
  ttftMs: number;
  retryCount: number;
  errorType: string;
  errorMessage: string;
  isStreamChunk: boolean;
  streamSequence: number;
  streamFinal: boolean;
  payloadFormat: string;
  stackTrace: string;
  timedOut: boolean;
  timeoutMs: number;
  createdAt: string; // ISO 8601 UTC
}) {
  const ndjson = encodeSpan(span) + "\n";
  const res = await analyticsInsert("spans", ndjson);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Span ingest failed (${analyticsBackend()}): ${res.status} ${body}`);
  }
  return insertResult(res);
}

export async function ingestEvaluationScore(score: {
  scoreId: string;
  projectId: string;
  traceId?: string;
  evaluatorId: string;
  scoreName: string;
  dataType: "boolean" | "numeric" | "categorical" | "text";
  valueNumeric: number;
  valueBoolean: boolean;
  valueCategorical: string;
  status: string;
  modelId?: string;
  environment?: string;
  createdAt: string;
}) {
  const res = await analyticsInsert("evaluation_scores", `${JSON.stringify(score)}\n`);
  if (!res.ok) throw new Error(`Evaluation score ingest failed (${analyticsBackend()}): ${res.status} ${await res.text()}`);
  return insertResult(res);
}

export async function getEvaluationScoreTimeseries(projectId: string, scoreName: string, days = 7) {
  const sql = `SELECT toStartOfHour(createdAt) AS bucket, count() AS sampleCount, avgIf(valueNumeric, dataType = 'numeric') AS averageScore, countIf(status IN ('failed', 'error')) / count() AS failureRate, countIf(dataType = 'boolean' AND valueBoolean = 1) / greatest(countIf(dataType = 'boolean'), 1) AS booleanPassRate FROM evaluation_scores WHERE projectId = '${sqlString(projectId)}' AND scoreName = '${sqlString(scoreName)}' AND createdAt >= now() - INTERVAL ${Math.min(Math.max(Math.floor(days), 1), 90)} DAY GROUP BY bucket ORDER BY bucket ASC`;
  const res = await analyticsSql(sql);
  if (!res.ok) throw new Error(`Evaluation score query failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.data as Array<{ bucket: string; sampleCount: number; averageScore: number; failureRate: number; booleanPassRate: number }>;
}

/**
 * Query spans for a specific run from ClickHouse.
 * The spans table is a plain MergeTree, so a span the SDK re-sent after a timeout is stored twice;
 * LIMIT 1 BY keeps one row per span (and per stream chunk) so the trace shows it once.
 */
export async function getSpansForRun(runId: string, projectId: string, columns = "*") {
  const sql =
    `SELECT ${columns} FROM spans WHERE runId = '${sqlString(runId)}' AND projectId = '${sqlString(projectId)}' ORDER BY createdAt ASC LIMIT 1 BY spanId, streamSequence`
  const res = await analyticsSql(sql);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  return inStartOrder(withoutFinishedNotes((data.data as SpanRow[]).map(restorePrecision)));
}

/** Steps by start time. Steps of the same millisecond go parent first, then by id so the order never changes between loads. */
function inStartOrder(spans: SpanRow[]) {
  const byId = new Map(spans.map((span) => [span.spanId, span]));
  const depth = (span: SpanRow) => {
    const seen = new Set([span.spanId]);
    for (let parent = byId.get(span.parentSpanId); parent && !seen.has(parent.spanId); parent = byId.get(parent.parentSpanId)) seen.add(parent.spanId);
    return seen.size;
  };
  return spans.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || depth(a) - depth(b) || (a.spanId < b.spanId ? -1 : a.spanId > b.spanId ? 1 : 0));
}

/** What a list of steps needs. Of the metadata, only the key that restorePrecision reads and the step an error came from. */
const STEP_LIST_COLUMNS = `runId, projectId, spanId, parentSpanId, spanType, toolName, modelId, errorType, errorMessage, timedOut, latencyMs, costUsd, createdAt, streamSequence, JSONExtractString(spans.metadata, 'causeStepId') AS causeStepId, if(JSONHas(spans.metadata, '${START_MS}'), concat('{"${START_MS}":', toString(JSONExtractUInt(spans.metadata, '${START_MS}')), '}'), '') AS metadata`;
const MAX_RETRY_INPUTS = 1000;

/**
 * The steps of a run in start order without their recorded text, so a long run stays cheap to list. `input` is empty,
 * except on tool calls that failed and were made again with the same input: recoveredFailures compares those.
 */
export async function getStepsForRun(runId: string, projectId: string) {
  const steps: Array<Omit<SpanRow, "output" | "stackTrace">> = (await getSpansForRun(runId, projectId, STEP_LIST_COLUMNS)).map((step) => ({ ...step, input: "" }));
  if (!steps.some((step) => step.toolName && isFailed(step))) return steps;
  const scope = `runId = '${sqlString(runId)}' AND projectId = '${sqlString(projectId)}' AND toolName != '' AND length(input) BETWEEN 1 AND 65536`;
  const repeated = await tinybirdRows<{ sharedInput: string; spanIds: string[] }>(
    `SELECT input AS sharedInput, groupUniqArray(spanId) AS spanIds FROM spans WHERE ${scope} AND cityHash64(toolName, input) IN (SELECT cityHash64(toolName, input) FROM spans WHERE ${scope} AND (errorType != '' OR spanType = 'error')) GROUP BY toolName, input HAVING length(spanIds) > 1 ORDER BY min(createdAt), sharedInput LIMIT ${MAX_RETRY_INPUTS}`,
  );
  const inputs = new Map(repeated.flatMap((row) => row.spanIds.map((id) => [id, row.sharedInput] as const)));
  return steps.map((step) => ({ ...step, input: inputs.get(step.spanId) ?? "" }));
}

/** Tokens and cost the stored steps of these runs already count, one row per step. */
export async function getStoredUsage(projectId: string, runIds: string[]) {
  const rows = await tinybirdRows<{ runId: string; spanId: string; parentSpanId: string; inputTokens: number; outputTokens: number; costUsd: number; traceId: string }>(
    `SELECT runId, spanId, parentSpanId, inputTokens, outputTokens, costUsd, JSONExtractString(metadata, '${TRACE_ID_KEY}') AS traceId FROM spans WHERE projectId = '${sqlString(projectId)}' AND runId IN (${runIds.map((id) => `'${sqlString(id)}'`).join(", ")}) LIMIT 1 BY runId, spanId, streamSequence`,
  );
  return rows.map((row) => ({ ...row, inputTokens: Number(row.inputTokens), outputTokens: Number(row.outputTokens), costUsd: Number(row.costUsd) }));
}

/** Which of these runs have a stored step. */
export async function storedRunIds(projectId: string, runIds: string[]) {
  const rows = await tinybirdRows<{ runId: string }>(`SELECT DISTINCT runId FROM spans WHERE projectId = '${sqlString(projectId)}' AND runId IN (${runIds.map((id) => `'${sqlString(id)}'`).join(", ")})`);
  return rows.map((row) => row.runId);
}

/** Input, output, metadata and tags of one stored span, for background jobs whose event carries only ids. */
export async function getStoredSpanText(projectId: string, runId: string, spanId: string, streamSequence = 0) {
  const sql = `SELECT input, output, metadata, tags FROM spans WHERE projectId = '${sqlString(projectId)}' AND runId = '${sqlString(runId)}' AND spanId = '${sqlString(spanId)}' AND streamSequence = ${Math.max(0, Math.floor(Number(streamSequence) || 0))} LIMIT 1`;
  const res = await analyticsSql(sql);
  if (!res.ok) throw new Error(`Analytics query failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  const row = (data.data as Array<{ input: string; output: string; metadata: string; tags: string[] }>)[0];
  if (!row) return null;
  // Storage adds an internal start-time key to metadata; evaluators get the metadata as it was sent.
  if (!row.metadata.includes(START_MS)) return row;
  try {
    const metadata = JSON.parse(row.metadata);
    delete metadata[START_MS];
    return { ...row, metadata: JSON.stringify(metadata) };
  } catch {
    return row;
  }
}

/** ClickHouse sends 64-bit counts as strings; the stats cache stores numbers, so every column except the label becomes a number. */
function numericRows<T>(rows: Array<Record<string, unknown>>, label: string): T[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, key === label ? value : Number(value)]))) as T[];
}

/**
 * Aggregate cost per day for a project.
 */
export async function getDailyCosts(projectId: string, days = 30) {
  const safeDays = clampDays(days);
  const sql = `
    SELECT
      toDate(createdAt) AS day,
      sum(costUsd)      AS totalCostUsd,
      count()           AS spanCount
    FROM ${uniqueSpans(`projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL ${safeDays} DAY`)}
    GROUP BY day
    ORDER BY day ASC
  `;
  const res = await analyticsSql(sql);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  return numericRows<{ day: string; totalCostUsd: number; spanCount: number }>(data.data, "day");
}

/**
 * Get per-model cost breakdown for a project.
 */
export async function getCostByModel(projectId: string, days = 30) {
  const safeDays = clampDays(days);
  const sql = `
    SELECT
      modelId,
      sum(costUsd)   AS totalCostUsd,
      ${UNKNOWN_COST_STEPS},
      count()        AS spanCount,
      avg(latencyMs) AS avgLatencyMs,
      quantile(0.50)(latencyMs) AS p50LatencyMs,
      quantile(0.75)(latencyMs) AS p75LatencyMs,
      quantile(0.90)(latencyMs) AS p90LatencyMs,
      quantile(0.95)(latencyMs) AS p95LatencyMs,
      quantile(0.99)(latencyMs) AS p99LatencyMs
    FROM ${uniqueSpans(`projectId = '${sqlString(projectId)}' AND ${STEP_TYPE} = 'llm' AND createdAt >= now() - INTERVAL ${safeDays} DAY`)}
    GROUP BY modelId
    ORDER BY totalCostUsd DESC
  `;
  const res = await analyticsSql(sql);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  return numericRows<{ modelId: string; totalCostUsd: number; unknownCostSteps: number; spanCount: number; avgLatencyMs: number; p50LatencyMs: number; p75LatencyMs: number; p90LatencyMs: number; p95LatencyMs: number; p99LatencyMs: number }>(data.data, "modelId");
}

/**
 * Get per-tool cost and latency breakdown for a project.
 * Model calls, agent steps and run ends carry a name in toolName too, so they are left out by type.
 */
export async function getCostByTool(projectId: string, days = 30) {
  const safeDays = clampDays(days);
  const sql = `
    SELECT
      toolName,
      sum(costUsd)   AS totalCostUsd,
      ${UNKNOWN_COST_STEPS},
      count()        AS spanCount,
      avg(latencyMs) AS avgLatencyMs
    FROM ${uniqueSpans(`projectId = '${sqlString(projectId)}' AND toolName != '' AND ${STEP_TYPE} NOT IN ('llm', 'agent', 'error') AND createdAt >= now() - INTERVAL ${safeDays} DAY`)}
    GROUP BY toolName
    ORDER BY totalCostUsd DESC
    LIMIT 10
  `;
  const res = await analyticsSql(sql);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  return numericRows<{ toolName: string; totalCostUsd: number; unknownCostSteps: number; spanCount: number; avgLatencyMs: number }>(data.data, "toolName");
}

/** Get cost, token, and latency breakdown per end-user identifier. */
export async function getCostByUser(projectId: string, days = 30) {
  const safeDays = clampDays(days);
  const range = `projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL ${safeDays} DAY`;
  const sql = `
    SELECT
      endUserId,
      sum(costUsd) AS totalCostUsd,
      sum(inputTokens + outputTokens) AS totalTokens,
      count() AS spanCount,
      avg(latencyMs) AS avgLatencyMs
    FROM ${spansWithRunIdentity(range, range, "endUserId != ''")}
    GROUP BY endUserId
    ORDER BY totalCostUsd DESC
    LIMIT 20
  `;
  const res = await analyticsSql(sql);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  return numericRows<{ endUserId: string; totalCostUsd: number; totalTokens: number; spanCount: number; avgLatencyMs: number }>(data.data, "endUserId");
}

export type TraceSearchFilters = {
  query?: string;
  sessionId?: string;
  endUserId?: string;
  environment?: string;
  release?: string;
  modelId?: string;
  tag?: string;
  status?: "all" | "error" | "healthy";
  minCostUsd?: number;
  minLatencyMs?: number;
  days?: number;
  limit?: number;
};

export async function searchTraces(projectId: string, filters: TraceSearchFilters) {
  const where = [`projectId = '${sqlString(projectId)}'`];
  const days = Math.min(Math.max(Math.floor(filters.days ?? 30), 1), 90);
  const limit = Math.min(Math.max(Math.floor(filters.limit ?? 50), 1), 100);
  where.push(`createdAt >= now() - INTERVAL ${days} DAY`);
  if (filters.sessionId) where.push(`sessionId = '${sqlString(filters.sessionId)}'`);
  if (filters.endUserId) where.push(`endUserId = '${sqlString(filters.endUserId)}'`);
  if (filters.environment) where.push(`environment = '${sqlString(filters.environment)}'`);
  if (filters.release) where.push(`release = '${sqlString(filters.release)}'`);
  if (filters.modelId) where.push(`modelId = '${sqlString(filters.modelId)}'`);
  if (filters.tag) where.push(`has(tags, '${sqlString(filters.tag)}')`);
  if (filters.query) {
    const value = sqlString(filters.query);
    where.push(`(positionCaseInsensitive(runId, '${value}') > 0 OR positionCaseInsensitive(traceName, '${value}') > 0 OR positionCaseInsensitive(metadata, '${value}') > 0 OR positionCaseInsensitive(input, '${value}') > 0 OR positionCaseInsensitive(output, '${value}') > 0)`);
  }

  const having = [];
  if (filters.status === "error") having.push("countIf(spanType = 'error') > 0");
  if (filters.status === "healthy") having.push("countIf(spanType = 'error') = 0");
  if (filters.minCostUsd !== undefined) having.push(`sum(costUsd) >= ${Number(filters.minCostUsd)}`);
  if (filters.minLatencyMs !== undefined) having.push(`max(latencyMs) >= ${Number(filters.minLatencyMs)}`);
  const sql = `
    SELECT
      runId,
      any(sessionId) AS sessionId,
      any(endUserId) AS endUserId,
      any(environment) AS environment,
      any(release) AS release,
      ${RUN_NAME} AS traceName,
      min(createdAt) AS startedAt,
      max(createdAt) AS lastSeenAt,
      count() AS spanCount,
      sum(costUsd) AS totalCostUsd,
      max(latencyMs) AS maxLatencyMs,
      max(ttftMs) AS ttftMs,
      sum(retryCount) AS retryCount,
      countIf(spanType = 'error') AS errorCount
    FROM ${uniqueSpans(where.join(" AND "))}
    GROUP BY runId
    ${having.length ? `HAVING ${having.join(" AND ")}` : ""}
    ORDER BY lastSeenAt DESC
    LIMIT ${limit}
  `;
  const res = await analyticsSql(sql);
  if (!res.ok) {
    throw new Error(`Analytics query failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.data as Array<{
    runId: string; sessionId: string; endUserId: string; environment: string; release: string;
    traceName: string; startedAt: string; lastSeenAt: string; spanCount: number;
    totalCostUsd: number; maxLatencyMs: number; ttftMs: number; retryCount: number; errorCount: number;
  }>;
}

/** Filterable step fields; tags is an array column. */
export const FACET_KEYS = ["traceName", "spanType", "toolName", "modelId", "errorType", "environment", "release", "endUserId", "sessionId", "tag"] as const;
export type FacetKey = (typeof FACET_KEYS)[number];

function facetCondition(key: FacetKey, values: string[]) {
  const list = values.map((value) => `'${sqlString(value)}'`).join(", ");
  return key === "tag" ? `hasAny(tags, [${list}])` : `${key} IN (${list})`;
}

export type TraceListFilters = {
  query?: string;
  fromMs: number;
  toMs: number;
  status?: "all" | "error" | "healthy";
  /** Only runs whose final outcome is failed. */
  failedOnly?: boolean;
  /** Checkbox filters: a trace matches when one of its steps has any of the chosen values (per field). */
  facets?: Partial<Record<FacetKey, string[]>>;
  /** Exclusions: a trace is dropped when one of its steps has any of these values (per field). */
  excludeFacets?: Partial<Record<FacetKey, string[]>>;
  minLatencyMs?: number;
  maxLatencyMs?: number;
  minCostUsd?: number;
  maxCostUsd?: number;
  /** Input plus output tokens of the whole trace. */
  minTokens?: number;
  maxTokens?: number;
  /** Traces containing an error from this group (id from traceErrorGroups). */
  errorGroup?: string;
  /** Traces in this topic (id from the topics endpoint); resolved to `topicRunIds` before the query runs. */
  topic?: string;
  /** Internal: run ids of the chosen topic. */
  topicRunIds?: string[];
  /** Internal: the topic was worked out from the newest traces only, because more matched than are read. */
  topicSampled?: boolean;
  /** Traces containing this agent-map step ("tool:<name>" or "model:<id>"). */
  node?: string;
  /** Traces that took this path (id from the paths endpoint). */
  path?: string;
  /** Traces that ran on this prompt version (id from the versions endpoint, for the same time range). */
  version?: string;
  /** Traces where step `to` ran directly after step `from` (agent-map arrow). */
  edge?: { from: string; to: string };
  /** Internal: matching ids resolved through the same Flow rules as the drawing. */
  flowRunIds?: string[];
  sort?: string;
  direction?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

export type TraceListRow = {
  /** Optional columns, present only when the list asked for them. */
  meta?: Record<string, string>;
  llmCalls?: number; toolCalls?: number; slowestStepMs?: number; slowestStepName?: string; avgStepMs?: number; ttftMs?: number; retries?: number; timeouts?: number;
  firstErrorType?: string; firstErrorMessage?: string; tools?: string; models?: string; rootType?: string;
  runId: string; traceName: string; startedAt: string; lastSeenAt: string; durationMs: number;
  spanCount: number; errorCount: number; recovered?: number | boolean; running?: number | boolean; unfinished?: number | boolean; totalCostUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number;
  modelId: string; endUserId: string; sessionId: string; environment: string; release: string;
  tags: string[]; inputPreview: string; outputPreview: string;
};

export const ERROR_TOOL = `if(toolName != '', toolName, modelId)`;
// The first 120 characters of the error message with the parts that change between occurrences (urls, emails, ids,
// paths, quoted values, long tokens, numbers) replaced, so similar failures group together. Regexes avoid backslashes
// so they read the same in JS and ClickHouse literals.
const ERROR_MESSAGE_KEY = `leftUTF8(trimBoth(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(
  replaceRegexpOne(substring(errorMessage, 1, 600), '${CALL_ENDING}', ''),
  '[a-zA-Z][a-zA-Z0-9+.-]*://[^[:space:]"<>]+', '<url>'),
  '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}', '<email>'),
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '<id>'),
  '(~|[.]{1,2})?(/[^/[:space:]"(),:;<>]+){2,}/?', '<path>'),
  '(sk|pk|rk|ghp|xox[a-z])[-_][A-Za-z0-9_-]{10,}', '<token>'),
  '[0-9a-fA-F]{8,}', '<id>'),
  '"[^"]*"|[\\x27][^\\x27]*[\\x27]', '<value>'),
  '[0-9]+([.][0-9]+)?', '<n>'),
  '[[:space:]]+', ' ')), 120)`;
/** Id of an error group: the same failure (step, error type, cleaned message) gets the same id. */
export const ERROR_GROUP_ID = `lower(hex(cityHash64(${ERROR_TOOL}, errorType, ${ERROR_MESSAGE_KEY})))`;
export const STEP_TYPE = `transform(lower(spanType), [${Object.keys(TYPE_ALIASES).map((key) => `'${key}'`).join(",")}], [${Object.values(TYPE_ALIASES).map((key) => `'${key}'`).join(",")}], lower(spanType))`;
const STEP_NAME = `multiIf(toolName != '', toolName, modelId != '', modelId, traceName != '', traceName, spanType != '', spanType, 'span')`;
/** A step that does work itself: not the run's root and not an agent/chain step that only wraps other steps (its time includes theirs). */
const WORK_STEP = `(parentSpanId != '' AND ${STEP_TYPE} != 'agent')`;
const NODE_KEY = `concat(${STEP_TYPE}, ':', ${STEP_NAME})`;

function rangeScope(projectId: string, filters: Pick<TraceListFilters, "fromMs" | "toMs">) {
  return `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(filters.fromMs / 1000)}) AND createdAt <= toDateTime(${Math.ceil(filters.toMs / 1000)})`;
}

function traceListClauses(projectId: string, filters: TraceListFilters) {
  const where = [
    `projectId = '${sqlString(projectId)}'`,
    `createdAt >= toDateTime(${Math.floor(filters.fromMs / 1000)})`,
    `createdAt <= toDateTime(${Math.ceil(filters.toMs / 1000)})`,
  ];
  const closedEarlier = closedEarlierSql(`projectId = '${sqlString(projectId)}'`, filters.fromMs);
  if (filters.failedOnly) where.push(`runId IN (${failedRunIdsSql(rangeScope(projectId, filters), closedEarlier)})`);
  // Facet counts use steps inside the range, so facet filters use the same range and the counts match the list.
  for (const key of FACET_KEYS) {
    const values = filters.facets?.[key];
    if (values?.length) where.push(`runId IN (SELECT runId FROM spans WHERE ${rangeScope(projectId, filters)} AND ${facetCondition(key, values)})`);
  }
  for (const key of FACET_KEYS) {
    const values = filters.excludeFacets?.[key];
    if (values?.length) where.push(`runId NOT IN (SELECT runId FROM spans WHERE ${rangeScope(projectId, filters)} AND ${facetCondition(key, values)})`);
  }
  if (filters.query) {
    const value = sqlString(filters.query);
    where.push(`runId IN (SELECT runId FROM spans WHERE ${rangeScope(projectId, filters)} AND (positionCaseInsensitive(runId, '${value}') > 0 OR positionCaseInsensitive(traceName, '${value}') > 0 OR positionCaseInsensitive(input, '${value}') > 0 OR positionCaseInsensitive(output, '${value}') > 0 OR positionCaseInsensitive(errorMessage, '${value}') > 0 OR positionCaseInsensitive(stackTrace, '${value}') > 0))`);
  }
  // Error groups and the agent map are computed from steps inside the range, so their filters use the same range.
  const scope = rangeScope(projectId, filters);
  if (filters.errorGroup) where.push(`runId IN (SELECT runId FROM spans WHERE ${scope} AND ${IS_ERROR} AND (runId, spanId) NOT IN (SELECT runId, parentSpanId FROM spans WHERE ${scope} AND ${IS_ERROR}) AND ${ERROR_GROUP_ID} = '${sqlString(filters.errorGroup)}')`);
  if (filters.topic) where.push(filters.topicRunIds?.length ? `runId IN (${filters.topicRunIds.map((id) => `'${sqlString(id)}'`).join(',')})` : '0');
  if (filters.node && !['__start__', '__end__'].includes(filters.node)) where.push(`runId IN (SELECT runId FROM spans WHERE ${scope} AND ${NODE_KEY} = '${sqlString(filters.node)}')`);
  if (filters.path) where.push(`runId IN (SELECT runId FROM (${pathRunsSql(scope)}) WHERE pathId = '${sqlString(filters.path)}')`);
  if (filters.version) where.push(`runId IN (SELECT runId FROM (${versionRunsSql(scope)}) WHERE versionId = '${sqlString(filters.version)}')`);
  if (filters.edge) where.push(filters.flowRunIds?.length ? `runId IN (${filters.flowRunIds.map((id) => `'${sqlString(id)}'`).join(',')})` : '0');
  const having: string[] = [];
  if (filters.status === "error") having.push("errorCount > 0");
  if (filters.status === "healthy") having.push("errorCount = 0");
  if (filters.minLatencyMs !== undefined) having.push(`durationMs >= ${Number(filters.minLatencyMs)}`);
  if (filters.maxLatencyMs !== undefined) having.push(`durationMs <= ${Number(filters.maxLatencyMs)}`);
  if (filters.minCostUsd !== undefined) having.push(`totalCostUsd >= ${Number(filters.minCostUsd)}`);
  if (filters.maxCostUsd !== undefined) having.push(`totalCostUsd <= ${Number(filters.maxCostUsd)}`);
  if (filters.minTokens !== undefined) having.push(`inputTokens + outputTokens >= ${Number(filters.minTokens)}`);
  if (filters.maxTokens !== undefined) having.push(`inputTokens + outputTokens <= ${Number(filters.maxTokens)}`);
  return { where: where.join(" AND "), having: having.length ? `HAVING ${having.join(" AND ")}` : "", closedEarlier };
}

// Shared by the full trace row and the lighter run-id filter so HAVING clauses mean the same thing in both.
// A trace whose last span is more than 5 minutes old is finished even without a run_end span, so SDK runs that never send
// one do not show as "running" forever. The SDK setup check and the onboarding connection test send one step and no run_end,
// so they count as finished at once instead of showing as a run in progress for their first five minutes.
export const finishedExpr = (closedEarlier?: string) => {
  const { running, over } = runState({ closedEarlier });
  return `(NOT ${running} AND (${over} OR startsWith(runId, 'doctor_') OR startsWith(runId, 'onboarding-') OR max(createdAt) < now() - INTERVAL 5 MINUTE OR countIf(${CLOSES_RUN}) > 0 OR countIf(parentSpanId = '' AND ${IS_ERROR}) > 0 OR argMaxIf(lower(JSONExtractString(metadata, 'status')), createdAt, parentSpanId = '' AND JSONExtractString(metadata, 'status') != '') NOT IN ('', 'running', 'pending', 'queued', 'in_progress', 'started')))`;
};

/** Run ids of every trace matching the filters, for queries that aggregate steps instead of traces. */
function matchingRunIds(where: string, having: string) {
  return `SELECT runId FROM (SELECT runId, ${DURATION_EXPR} AS durationMs, ${ERROR_COUNT_EXPR} AS errorCount, sum(costUsd) AS totalCostUsd, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens FROM ${uniqueSpans(where)} GROUP BY runId ${having})`;
}

/** The input a run is shown by: the root step's when it has one, otherwise the earliest step's that is not a side call. */
const RUN_INPUT = `multiIf(countIf(parentSpanId = '' AND input != '') > 0, argMinIf(input, ${STEP_ORDER}, parentSpanId = '' AND input != ''), countIf(input != '' AND NOT ${INTERNAL_CALL}) > 0, argMinIf(input, ${STEP_ORDER}, input != '' AND NOT ${INTERNAL_CALL}), argMinIf(input, ${STEP_ORDER}, input != ''))`;
/** The root step is the person's own function, so its input holds arguments and not a call to a model. */
const ROOT_ARGUMENTS = `argMinIf(${STEP_TYPE} != 'llm', ${STEP_ORDER}, parentSpanId = '' AND input != '')`;
/** What the user asked in this run: the newest user message when the input is a chat, otherwise the start of the input. */
export const INPUT_PREVIEW_EXPR = `substring(${latestUserTextSql(RUN_INPUT, ROOT_ARGUMENTS)}, 1, 280)`;

const traceAggregate = (closedEarlier?: string) => `
  runId,
  ${RUN_NAME} AS traceName,
  min(createdAt) AS startedAt,
  max(createdAt) AS lastSeenAt,
  ${DURATION_EXPR} AS durationMs,
  ${STEP_COUNT} AS spanCount,
  ${runOutcomeSql(closedEarlier)},
  sum(costUsd) AS totalCostUsd,
  ${UNKNOWN_COST_STEPS},
  sum(inputTokens) AS inputTokens,
  sum(outputTokens) AS outputTokens,
  argMaxIf(modelId, costUsd, modelId != '') AS modelId,
  anyIf(endUserId, endUserId != '') AS endUserId,
  anyIf(sessionId, sessionId != '') AS sessionId,
  anyIf(environment, environment != '') AS environment,
  anyIf(release, release != '') AS release,
  groupUniqArrayArray(tags) AS tags,
  ${INPUT_PREVIEW_EXPR} AS inputPreview,
  substring(if(countIf(parentSpanId = '' AND output != '') > 0, argMaxIf(output, ${STEP_ORDER}, parentSpanId = '' AND output != ''), argMaxIf(output, ${STEP_ORDER}, output != '' AND spanType NOT IN ('tool', 'retrieval'))), 1, 280) AS outputPreview`;

export async function tinybirdRows<T>(sql: string, settings?: Record<string, string>): Promise<T[]> {
  const res = await analyticsSql(sql, { settings });
  if (!res.ok) throw new Error(`Analytics query failed: ${res.status} ${await res.text()}`);
  return (await res.json()).data as T[];
}

/**
 * Per-trace values the list can show as optional columns. They are computed only for the traces on the page
 * and only when a column asks for them, so they cost nothing for the charts, counts and filters.
 */
const EXTRA_COLUMNS: Record<string, { sql: string; numeric?: boolean }> = {
  llmCalls: { sql: `countIf(${STEP_TYPE} = 'llm')`, numeric: true },
  toolCalls: { sql: `countIf(${STEP_TYPE} = 'tool')`, numeric: true },
  slowestStepMs: { sql: `if(countIf(${WORK_STEP}) > 0, maxIf(latencyMs, ${WORK_STEP}), max(latencyMs))`, numeric: true },
  slowestStepName: { sql: `if(countIf(${WORK_STEP}) > 0, argMaxIf(${STEP_NAME}, latencyMs, ${WORK_STEP}), argMax(${STEP_NAME}, latencyMs))` },
  avgStepMs: { sql: `avg(latencyMs)`, numeric: true },
  ttftMs: { sql: `minIf(ttftMs, ttftMs > 0)`, numeric: true },
  retries: { sql: `sum(retryCount)`, numeric: true },
  timeouts: { sql: `countIf(timedOut)`, numeric: true },
  firstErrorType: { sql: `argMinIf(errorType, ${STEP_ORDER}, ${IS_ERROR})` },
  firstErrorMessage: { sql: `substring(argMinIf(errorMessage, ${STEP_ORDER}, ${IS_ERROR}), 1, 200)` },
  tools: { sql: `arrayStringConcat(arraySlice(arraySort(groupUniqArrayIf(toolName, toolName != '')), 1, 6), ', ')` },
  models: { sql: `arrayStringConcat(arraySlice(arraySort(groupUniqArrayIf(spans.modelId, spans.modelId != '')), 1, 4), ', ')` },
  rootType: { sql: `anyIf(${STEP_TYPE}, parentSpanId = '')` },
};
export const EXTRA_COLUMN_IDS = Object.keys(EXTRA_COLUMNS);
export const MAX_META_COLUMNS = 20;
const META_KEY = /^[\w.\- :/]{1,60}$/;

/** A metadata key that is safe to read; anything else is ignored. */
export function metadataKey(value: string) {
  return value !== START_MS && META_KEY.test(value) ? value : null;
}

function metadataValueSql(key: string) {
  const value = `substring(replaceRegexpAll(JSONExtractRaw(metadata, '${sqlString(key)}'), '^"|"$', ''), 1, 200)`;
  return `argMinIf(${value}, ${STEP_ORDER}, JSONExtractRaw(metadata, '${sqlString(key)}') != '')`;
}

export type ListOptions = { extras?: string[]; meta?: string[] };

/** One page of traces (one row per run) plus the total matching count. */
export async function listTraces(projectId: string, filters: TraceListFilters, options: ListOptions = {}) {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const pageSize = Math.min(Math.max(Math.floor(filters.pageSize ?? 50), 10), 200);
  const page = Math.max(Math.floor(filters.page ?? 0), 0);
  const sort = validTraceSort(filters.sort);
  const extra = EXTRA_COLUMNS[sort];
  const meta = sort.startsWith("meta:") ? metadataKey(sort.slice(5)) : null;
  const expression = extra?.sql ?? (meta ? metadataValueSql(meta) : null);
  const sortColumn = expression ? "sortValue" : TRACE_SORT_FIELDS[sort] ?? "startedAt";
  const direction = filters.direction === "asc" ? "ASC" : "DESC";
  const dir = direction as "ASC" | "DESC";
  if (!expression && isLeanSort(sort)) {
    // Fast path: choose the page from lean rows, then read the heavy text columns for those runs only.
    const [ids, totals] = await Promise.all([
      tinybirdRows<{ runId: string }>(leanPageSql({ where, having, closedEarlier, sortColumn, direction: dir, pageSize, page })),
      tinybirdRows<{ total: number }>(leanCountSql({ where, having, closedEarlier })),
    ]);
    const runIds = ids.map((row) => row.runId);
    const full = runIds.length ? await tinybirdRows<TraceListRow>(pageRowsSql({ aggregate: traceAggregate(closedEarlier), where, runIds, quote: sqlString })) : [];
    return { rows: await withExtraColumns(projectId, filters, inPageOrder(runIds, full), options), total: Number(totals[0]?.total ?? 0), page, pageSize, sampled: filters.topicSampled === true };
  }
  const grouped = `SELECT ${traceAggregate(closedEarlier)}${expression ? `, ${expression} AS sortValue` : ""} FROM ${uniqueSpans(where)} GROUP BY runId ${having}`;
  const [rows, totals] = await Promise.all([
    tinybirdRows<TraceListRow>(`${grouped} ORDER BY ${sortColumn} ${direction}, runId LIMIT ${pageSize} OFFSET ${page * pageSize}`),
    tinybirdRows<{ total: number }>(`SELECT count() AS total FROM (${grouped})`),
  ]);
  return { rows: await withExtraColumns(projectId, filters, rows, options), total: Number(totals[0]?.total ?? 0), page, pageSize, sampled: filters.topicSampled === true };
}

/** One run's trace row, scoped to the project; null when the project has no spans for that run id. */
export async function getRunSummary(projectId: string, runId: string, options: ListOptions = {}) {
  const rows = await tinybirdRows<TraceListRow>(
    `SELECT ${traceAggregate()} FROM ${uniqueSpans(`projectId = '${sqlString(projectId)}' AND runId = '${sqlString(runId)}'`)} GROUP BY runId LIMIT 1`,
  );
  if (!rows.length) return null;
  const range = { fromMs: 0, toMs: Date.now() + 86_400_000 };
  return (await withExtraColumns(projectId, { ...range }, rows, options))[0] ?? null;
}

const TRACE_ROW_NUMBERS = ["durationMs", "spanCount", "errorCount", "totalCostUsd", "unknownCostSteps", "inputTokens", "outputTokens"] as const;

/** ClickHouse quotes 64-bit counts and sums as strings; the row contract has numbers. Ids and text stay as they are. */
function numericTraceRow(row: TraceListRow): TraceListRow {
  const next: Record<string, unknown> = { ...row };
  for (const key of TRACE_ROW_NUMBERS) {
    if (key in next) next[key] = Number.isFinite(Number(next[key])) ? Number(next[key]) : 0;
  }
  return next as TraceListRow;
}

async function withExtraColumns(projectId: string, filters: TraceListFilters, listed: TraceListRow[], options: ListOptions) {
  const rows = listed.map(numericTraceRow);
  const requested = (options.extras ?? []).filter((id) => id in EXTRA_COLUMNS);
  // The slowest-step column shows the step's name beside its time.
  const extras = requested.includes("slowestStepMs") ? [...requested, "slowestStepName"] : requested;
  const keys = [...new Set((options.meta ?? []).map(metadataKey).filter((key): key is string => key !== null))].slice(0, MAX_META_COLUMNS);
  if (!rows.length || (!extras.length && !keys.length)) return rows;
  const selects = [
    ...extras.map((id) => `${EXTRA_COLUMNS[id]!.sql} AS x_${id}`),
    // The first non-empty value of the key on any step of the trace, unquoted and capped.
    ...keys.map((key, index) => `${metadataValueSql(key)} AS m_${index}`),
  ];
  const runIds = rows.map((row) => `'${sqlString(row.runId)}'`).join(",");
  const found = await tinybirdRows<Record<string, string | number>>(`
    SELECT runId, ${selects.join(", ")} FROM spans
    WHERE ${rangeScope(projectId, filters)} AND runId IN (${runIds}) GROUP BY runId`);
  const byRun = new Map(found.map((row) => [String(row.runId), row]));
  return rows.map((row) => {
    const extra = byRun.get(row.runId);
    if (!extra) return row;
    const merged: Record<string, unknown> = { ...row };
    for (const id of extras) merged[id] = EXTRA_COLUMNS[id]!.numeric ? (Number.isFinite(Number(extra[`x_${id}`])) ? Number(extra[`x_${id}`]) : 0) : String(extra[`x_${id}`] ?? "");
    if (keys.length) merged.meta = Object.fromEntries(keys.map((key, index) => [key, String(extra[`m_${index}`] ?? "")]));
    return merged as TraceListRow;
  });
}

/** Metadata keys seen on traces in the range, most common first, for the list's optional metadata columns. */
export async function traceMetadataKeys(projectId: string, filters: Pick<TraceListFilters, "fromMs" | "toMs">) {
  const rows = await tinybirdRows<{ key: string; traces: number }>(`
    SELECT key, uniqExact(runId) AS traces FROM spans ARRAY JOIN JSONExtractKeys(metadata) AS key
    WHERE ${rangeScope(projectId, filters)} AND key != '${START_MS}' AND metadata != '' AND metadata != '{}'
    GROUP BY key ORDER BY traces DESC, key LIMIT 120`);
  return rows.filter((row) => metadataKey(row.key) !== null).map((row) => ({ key: row.key, traces: Number(row.traces) }));
}

export type HistogramBucket = {
  bucket: string; traces: number; errors: number; costUsd: number; unknownCostSteps?: number; tokens: number;
  /** Duration percentiles of the finished traces in the bucket; null when none finished. */
  p50DurationMs: number | null; p95DurationMs: number | null;
};

/** Per-bucket totals for the list chart and the Chart view; the bucket size follows the selected range. */
export async function traceHistogram(projectId: string, filters: TraceListFilters) {
  return (await traceSummary(projectId, filters)).histogram;
}

export type ActivityDay = { day: string; traces: number; errors: number; costUsd: number; unknownCostSteps?: number };
export const ACTIVITY_DAYS = 371;

/** A time zone name this server can pass to ClickHouse; anything else is read as UTC. */
export function activityTimeZone(value: string | null | undefined) {
  if (!value || value === "UTC") return "UTC";
  try {
    return Intl.supportedValuesOf("timeZone").includes(value) ? value : "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * Traces, traces with errors and cost per calendar day (in the reader's time zone) for the last 53 weeks.
 * The filters apply but the page's time range does not, so the grid always shows the longer pattern.
 */
export async function traceActivity(projectId: string, filters: TraceListFilters, timeZone: string, now = Date.now()) {
  const scoped: TraceListFilters = { ...filters, fromMs: now - ACTIVITY_DAYS * 86_400_000, toMs: now };
  const { where, having, closedEarlier } = traceListClauses(projectId, scoped);
  const zone = sqlString(activityTimeZone(timeZone));
  const rows = await tinybirdRows<{ day: string; traces: number; errors: number; costUsd: number; unknownCostSteps: number }>(`
    SELECT toString(toDate(startedAt, '${zone}')) AS day, count() AS traces, countIf(${FAILED_RUN}) AS errors, sum(totalCostUsd) AS costUsd, sum(unknownCostSteps) AS unknownCostSteps
    FROM (SELECT ${leanAggregate(closedEarlier)}, ${UNKNOWN_COST_STEPS} FROM ${uniqueSpans(where)} GROUP BY runId ${having})
    GROUP BY day ORDER BY day`);
  const finite = (value: number | string) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
  return rows.map((row): ActivityDay => ({ day: String(row.day), traces: finite(row.traces), errors: finite(row.errors), costUsd: finite(row.costUsd), unknownCostSteps: finite(row.unknownCostSteps) }));
}

export type TraceStats = {
  /** errors counts runs that ended failed; recovered counts runs that hit errors and finished through a retry. */
  traces: number; errors: number; recovered: number; p50DurationMs: number; p95DurationMs: number; p99DurationMs: number;
  totalCostUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number; runningTraces: number;
};

/** Totals for every trace matching the filters (not just the visible page) for the summary strip. */
export async function traceStats(projectId: string, filters: TraceListFilters): Promise<TraceStats> {
  return (await traceSummary(projectId, filters)).stats;
}

type TraceSummary = { histogram: { bucketSeconds: number; buckets: HistogramBucket[] }; stats: TraceStats };
const summariesInFlight = new Map<string, Promise<TraceSummary>>();

/**
 * The chart buckets and the summary totals come from one pass over the matching traces: the totals are the
 * WITH TOTALS row of the bucketed query. Pages ask for both at once, so a second call with the same filters
 * while the first is still running shares its query. Nothing is kept once the query settles.
 */
function traceSummary(projectId: string, filters: TraceListFilters) {
  const key = JSON.stringify([projectId, filters]);
  const running = summariesInFlight.get(key);
  if (running) return running;
  const promise = readTraceSummary(projectId, filters).finally(() => summariesInFlight.delete(key));
  summariesInFlight.set(key, promise);
  return promise;
}

async function readTraceSummary(projectId: string, filters: TraceListFilters): Promise<TraceSummary> {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const spanSeconds = Math.max(60, Math.floor((filters.toMs - filters.fromMs) / 1000));
  // Up to 120 bars: a day is 15 minute bars, a week is 2 hour bars, a month is 6 hour bars.
  const bucketSeconds = [60, 300, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400].find((size) => spanSeconds / size <= 120) ?? 86400;
  // Outer names differ from the per-run columns they total, so no outer expression reads a total by mistake.
  const res = await analyticsSql(`
    SELECT toStartOfInterval(startedAt, INTERVAL ${bucketSeconds} SECOND) AS bucket, count() AS traces, countIf(${FAILED_RUN}) AS errors,
      countIf(recovered) AS recoveredRuns, countIf(finished) AS finishedTraces, countIf(NOT finished) AS runningTraces,
      sum(totalCostUsd) AS costUsd, sum(unknownCostSteps) AS unknownCostStepTotal, sum(inputTokens) AS inputTokenTotal, sum(outputTokens) AS outputTokenTotal,
      quantileExactIf(0.5)(durationMs, finished) AS p50DurationMs, quantileExactIf(0.95)(durationMs, finished) AS p95DurationMs, quantileExactIf(0.99)(durationMs, finished) AS p99DurationMs
    FROM (SELECT ${leanAggregate(closedEarlier)}, ${UNKNOWN_COST_STEPS}, ${finishedExpr(closedEarlier)} AS finished FROM ${uniqueSpans(where)} GROUP BY runId ${having})
    GROUP BY bucket WITH TOTALS ORDER BY bucket`);
  if (!res.ok) throw new Error(`Analytics query failed: ${res.status} ${await res.text()}`);
  const body = (await res.json()) as { data: SummaryRow[]; totals?: SummaryRow };
  const finite = (value: number | string | undefined) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
  const total = body.totals ?? {};
  return {
    histogram: {
      bucketSeconds,
      buckets: body.data.map((row): HistogramBucket => ({
        bucket: String(row.bucket), traces: finite(row.traces), errors: finite(row.errors), costUsd: finite(row.costUsd), unknownCostSteps: finite(row.unknownCostStepTotal),
        tokens: finite(row.inputTokenTotal) + finite(row.outputTokenTotal),
        p50DurationMs: finite(row.finishedTraces) > 0 ? finite(row.p50DurationMs) : null,
        p95DurationMs: finite(row.finishedTraces) > 0 ? finite(row.p95DurationMs) : null,
      })),
    },
    stats: {
      traces: finite(total.traces), recovered: finite(total.recoveredRuns), runningTraces: finite(total.runningTraces), errors: finite(total.errors),
      p50DurationMs: finite(total.p50DurationMs), p95DurationMs: finite(total.p95DurationMs), p99DurationMs: finite(total.p99DurationMs),
      totalCostUsd: finite(total.costUsd), unknownCostSteps: finite(total.unknownCostStepTotal), inputTokens: finite(total.inputTokenTotal), outputTokens: finite(total.outputTokenTotal),
    },
  };
}

type SummaryRow = Partial<Record<"bucket" | "traces" | "errors" | "recoveredRuns" | "finishedTraces" | "runningTraces" | "costUsd" | "unknownCostStepTotal" | "inputTokenTotal" | "outputTokenTotal" | "p50DurationMs" | "p95DurationMs" | "p99DurationMs", number | string>>;

export type ErrorGroup = {
  id: string; tool: string; errorType: string; message: string; sample: string;
  count: number; traces: number; firstSeen: string; lastSeen: string;
  recoveredTraces?: number;
  /** Traces still going, which may yet get past the error. */
  runningTraces?: number;
  /** Distinct end users whose traces hit this error; steps without a user id are not counted. */
  users: number;
  /** Release of the earliest and latest error in the group; only present when those steps carry a release. */
  firstRelease?: string; lastRelease?: string;
  /** A trace that contains this error, used to open an example. */
  sampleRunId?: string;
  /** Set when a member marked the group resolved and no newer error has appeared. */
  resolved?: boolean;
  /** Set when the group was resolved and the same error was seen again afterwards. */
  cameBack?: boolean;
};

/** SQL for both ends of a long error text: a JSON body starts it and a traceback names its error last. */
export const errorEnds = (text: string) => `if(lengthUTF8(${text}) > 8000, concat(substringUTF8(${text}, 1, 4000), '\\n', substringUTF8(${text}, -4000)), ${text})`;

/** Goes first when a group's example is picked: a caller who was told it worked needs a call back, which one newer call without the claim must not hide. */
const TOLD_CALLER = `endsWith(errorMessage, '${TOLD_IT_WORKED}')`;

export const ERROR_GROUP_DEFAULT_LIMIT = 20;
/** Most error groups one request can return, however many are asked for. */
export const ERROR_GROUP_MAX_LIMIT = 100;

/** Whole number between the default and the cap; anything unusable gives the default. */
export function errorGroupLimit(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value)) return ERROR_GROUP_DEFAULT_LIMIT;
  return Math.min(Math.max(Math.floor(value), ERROR_GROUP_DEFAULT_LIMIT), ERROR_GROUP_MAX_LIMIT);
}

/**
 * The most frequent error groups (20 unless a larger limit up to 100 is asked for) among the steps of every trace
 * matching the filters. Groups resolved at the given times (ms by group id) are excluded before the limit unless
 * no times are passed, so the page stays full.
 */
export async function traceErrorGroups(projectId: string, filters: TraceListFilters, resolvedAt: ResolvedAtBySignature = {}, limit?: number) {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const unresolved = unresolvedGroupCondition(resolvedAt, "id", "max(createdAt)");
  const rows = await tinybirdRows<ErrorGroup & { totalGroups: number; firstRelease: string; lastRelease: string }>(`
    SELECT ${ERROR_GROUP_ID} AS id, ${ERROR_TOOL} AS tool, errorType, ${ERROR_MESSAGE_KEY} AS message,
      ${errorEnds(`argMaxIf(errorMessage, tuple(${TOLD_CALLER}, createdAt), errorMessage != '')`)} AS sample, argMax(runId, tuple(NOT runRecovered AND NOT runRunning, ${TOLD_CALLER}, createdAt)) AS sampleRunId,
      count() AS count, uniqExact(runId) AS traces, uniqExactIf(runId, runRecovered) AS recoveredTraces, uniqExactIf(runId, runRunning) AS runningTraces, uniqExactIf(endUserId, endUserId != '') AS users,
      min(createdAt) AS firstSeen, max(createdAt) AS lastSeen,
      argMinIf(release, createdAt, release != '') AS firstRelease, argMaxIf(release, createdAt, release != '') AS lastRelease, count() OVER () AS totalGroups
    ${errorStepsSql(rangeScope(projectId, filters), where, having, closedEarlier)}
    GROUP BY id, tool, errorType, message${unresolved ? `\n    HAVING ${unresolved}` : ""}
    ORDER BY count DESC, traces DESC, id
    LIMIT ${errorGroupLimit(limit)}`);
  return {
    total: Number(rows[0]?.totalGroups ?? 0),
    groups: rows.map((row) => ({ ...row, sample: dropCutWords(String(row.sample ?? "")) })).map((row): ErrorGroup => ({
      id: row.id, tool: row.tool, errorType: row.errorType, // `message` was the grouping key; people get the newest example in words. The id stays built from the key.
      message: readableError(row.sample) || row.message, sample: shortError(row.sample), sampleRunId: row.sampleRunId || undefined,
      count: Number(row.count), traces: Number(row.traces), recoveredTraces: Number(row.recoveredTraces ?? 0), runningTraces: Number(row.runningTraces ?? 0), users: Number(row.users ?? 0), firstSeen: row.firstSeen, lastSeen: row.lastSeen, ...releaseFieldsFromRow(row),
    })),
  };
}

/** Most traces whose first input is read for topic grouping; older matches are left out. */
export const TOPIC_TRACE_LIMIT = 2000;

/**
 * The first input and error or timeout flag of the newest traces matching the filters, plus how many traces matched.
 * With `errors`, failed traces also carry their error text, which is raw: mask it before showing it.
 */
export async function traceTopicInputs(projectId: string, filters: TraceListFilters, { errors = false } = {}) {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const rows = await tinybirdRows<{ runId: string; firstInput: string; errorCount: number; recovered: number; running: number; timeoutCount: number; matched: number }>(`
    SELECT runId, firstInput, errorCount, recovered, running, timeoutCount, count() OVER () AS matched FROM (
      SELECT runId, min(createdAt) AS startedAt, ${DURATION_EXPR} AS durationMs, ${runOutcomeSql(closedEarlier)}, countIf(timedOut) AS timeoutCount,
        sum(costUsd) AS totalCostUsd, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens,
        substring(if(countIf(parentSpanId = '' AND input != '') > 0, argMinIf(input, ${STEP_ORDER}, parentSpanId = '' AND input != ''), argMinIf(input, ${STEP_ORDER}, input != '')), 1, 2000) AS firstInput
      FROM ${uniqueSpans(where)} GROUP BY runId ${having})
    ORDER BY startedAt DESC, runId
    LIMIT ${TOPIC_TRACE_LIMIT}`);
  const traces = rows.map((row) => ({ runId: row.runId, input: row.firstInput, hasError: Number(row.errorCount) > 0 && !Number(row.recovered) && !Number(row.running), timedOut: Number(row.timeoutCount) > 0 }));
  const messages = errors ? await traceErrorTexts(projectId, filters, traces.filter((trace) => trace.hasError).map((trace) => trace.runId)) : undefined;
  return {
    total: Number(rows[0]?.matched ?? 0),
    traces: traces.map((trace) => ({ ...trace, errorMessage: trace.hasError ? messages?.get(trace.runId) : undefined })),
  };
}

/** Each run's latest error text among its deepest failed steps, the steps an error group counts. */
async function traceErrorTexts(projectId: string, filters: TraceListFilters, runIds: string[]) {
  if (!runIds.length) return new Map<string, string>();
  const failed = `${rangeScope(projectId, filters)} AND runId IN (${runIds.map((id) => `'${sqlString(id)}'`).join(",")}) AND ${IS_ERROR}`;
  // Two lists of up to 2,000 run ids of up to 200 characters pass ClickHouse's default 256 KiB query size.
  const rows = await tinybirdRows<{ runId: string; errorText: string }>(`
    SELECT runId, argMax(${errorEnds("if(errorMessage != '', errorMessage, errorType)")}, tuple(errorMessage != '', ${STEP_ORDER})) AS errorText
    FROM ${uniqueSpans(failed)}
    WHERE (runId, spanId) NOT IN (SELECT runId, parentSpanId FROM spans WHERE ${failed})
    GROUP BY runId`, { max_query_size: "8388608" });
  return new Map(rows.map((row) => [row.runId, dropCutWords(String(row.errorText ?? ""))]));
}

/** Newest traces matching the filters whose last span is over 5 minutes old, with their id and the time of the last span. */
export async function finishedTraceRunIds(projectId: string, filters: TraceListFilters, limit: number) {
  const { where, having } = traceListClauses(projectId, filters);
  const quiet = "max(createdAt) < now() - INTERVAL 5 MINUTE";
  const rows = await tinybirdRows<{ runId: string }>(`
    SELECT runId FROM (
      SELECT runId, min(createdAt) AS startedAt, ${DURATION_EXPR} AS durationMs, ${ERROR_COUNT_EXPR} AS errorCount,
        sum(costUsd) AS totalCostUsd, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens
      FROM ${uniqueSpans(where)} GROUP BY runId ${having ? `${having} AND ${quiet}` : `HAVING ${quiet}`})
    ORDER BY startedAt DESC, runId
    LIMIT ${Math.max(1, Math.floor(limit))}`);
  return rows.map((row) => row.runId);
}

export type BackfillRun = { runId: string; spanId: string; spanType: string; modelId: string; input: string; output: string };

/**
 * Finished runs (quiet for 5 minutes) in a time range with the step an evaluator grades: the run's closing step,
 * or its last step when none closed. Text is read only for the runs asked for, never for the whole scan.
 */
export async function backfillRuns(projectId: string, fromMs: number, toMs: number, limit: number, runIds?: string[]) {
  const where = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND createdAt <= toDateTime(${Math.ceil(toMs / 1000)})${runIds ? ` AND runId IN (${runIds.map((id) => `'${sqlString(id)}'`).join(",")})` : ""}`;
  // spans.x is the stored column: plain spanType and spanId would mean the results of the same name below, which ClickHouse refuses.
  const last = `tuple(spans.spanType = 'run_end', createdAt, ${START_MS_EXPR}, spans.spanId)`;
  const text = runIds ? `substring(argMax(input, ${last}), 1, 8000) AS input, substring(argMax(output, ${last}), 1, 8000) AS output` : `'' AS input, '' AS output`;
  const [rows, total] = await Promise.all([
    tinybirdRows<BackfillRun>(`SELECT runId, argMax(spanId, ${last}) AS spanId, argMax(spanType, ${last}) AS spanType, argMax(modelId, ${last}) AS modelId, ${text}
      FROM spans WHERE ${where} GROUP BY runId HAVING max(createdAt) < now() - INTERVAL 5 MINUTE ORDER BY min(createdAt) DESC, runId LIMIT ${Math.max(1, Math.floor(limit))}`),
    runIds ? Promise.resolve(null) : tinybirdRows<{ total: string | number }>(`SELECT count() AS total FROM (SELECT runId FROM spans WHERE ${where} GROUP BY runId HAVING max(createdAt) < now() - INTERVAL 5 MINUTE)`),
  ]);
  return { rows, total: total ? Number(total[0]?.total ?? 0) : rows.length };
}

/** How many step rows each project has stored. Reads only the first key column, so it stays cheap on a large table. */
export async function projectStepCounts() {
  const rows = await tinybirdRows<{ projectId: string; stepCount: string | number }>(`SELECT projectId, count() AS stepCount FROM spans GROUP BY projectId`);
  return rows.map((row) => ({ projectId: row.projectId, steps: Number(row.stepCount) }));
}

/**
 * Runs with more stored steps than their label was made from: never labelled, or grown since. Counting steps rather
 * than comparing times also catches imported runs and late steps, whose own times can be long past.
 * `ready` runs can be labelled: they closed at least 10 seconds ago (so their last steps have arrived) or have been
 * quiet for 5 minutes. A run that goes on after that grows, and is labelled again. `failed` is the rule in runSummaryFromSpans.
 */
function runsToLabelSql(projectId: string, sinceMs?: number) {
  const project = `projectId = '${sqlString(projectId)}'`;
  const { running, gotPast } = runState();
  return `(SELECT runId, stepCount, startedAt, ready, failed, labelledStatus FROM (
      SELECT runId, count() AS stepCount, min(createdAt) AS startedAt,
        max(createdAt) < now() - INTERVAL 5 MINUTE OR (countIf(${CLOSES_RUN}) > 0 AND max(createdAt) < now() - INTERVAL 10 SECOND) AS ready,
        countIf(${IS_ERROR} OR timedOut) > 0 AND NOT ${running} AND NOT ${gotPast} AS failed
      FROM spans WHERE ${project}${sinceMs === undefined ? "" : ` AND createdAt >= toDateTime(${Math.floor(sinceMs / 1000)})`} GROUP BY runId
    ) AS stored LEFT ANY JOIN (
      SELECT runId, max(steps) AS labelledSteps, argMax(status, (steps, updatedAt)) AS labelledStatus FROM run_labels WHERE ${project} GROUP BY runId
    ) AS labels USING (runId) WHERE stepCount > labelledSteps)`;
}

export type RunToLabel = { runId: string; steps: number; ready: boolean; failed: boolean; startedAt: string };

/** Runs waiting for a label, the ready ones first and newest first, so a large import never holds up today's failures. */
export async function runsToLabel(projectId: string, limit: number): Promise<RunToLabel[]> {
  const rows = await tinybirdRows<{ runId: string; stepCount: string | number; ready: number; failed: number; startedAtSeconds: string | number }>(`
    SELECT runId, stepCount, ready, failed, toUnixTimestamp(startedAt) AS startedAtSeconds FROM ${runsToLabelSql(projectId)}
    ORDER BY ready DESC, startedAt DESC, runId
    LIMIT ${Math.max(1, Math.floor(limit))}`);
  return rows.map((row) => ({ runId: row.runId, steps: Number(row.stepCount), ready: Boolean(Number(row.ready)), failed: Boolean(Number(row.failed)), startedAt: new Date(Number(row.startedAtSeconds) * 1000).toISOString() }));
}

/**
 * Runs started in the window that the failure counts miss: all of them, and those that failed. A run already counted
 * as failed is left out, and so is a healthy one that only has more healthy steps. `ready` is every run that can be labelled now.
 */
export type PendingLabels = { runs: number; failed: number; ready: number };

async function readPendingLabels(projectId: string, fromMs: number, toMs: number): Promise<PendingLabels> {
  // A run that started in the window has no step before it, so older steps need not be read. A run still going without an error is not waiting for anything.
  const missedFailure = "(failed AND labelledStatus != 'failed')";
  const [row] = await tinybirdRows<Record<"waiting" | "waitingFailed" | "waitingReady", string | number>>(`
    SELECT countIf(${missedFailure} OR (ready AND labelledStatus = '')) AS waiting, countIf(${missedFailure}) AS waitingFailed, countIf(ready) AS waitingReady
    FROM ${runsToLabelSql(projectId, fromMs)}
    WHERE startedAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND startedAt < toDateTime(${Math.floor(toMs / 1000)})`);
  return { runs: Number(row?.waiting ?? 0), failed: Number(row?.waitingFailed ?? 0), ready: Number(row?.waitingReady ?? 0) };
}

export type FailureImpactRow = {
  failureType: string; runs: number; /** Runs whose status is failed. */ failed: number; recovered: number; users: number; replied: number; frustrated: number;
  costUsd: number; wastedAfterFailureUsd: number; avgTimeToFailMs: number; previousRuns: number;
};

/** One run behind a failure type. `stepId` is the step that shows the failure (empty when no single step does), `evidence` why it got the type. */
export type FailureRun = { failureType: string; runId: string; startedAt: string; status: string; endUserId: string; stepId: string; evidence: string; costUsd: number };
/** Newest runs listed for each failure type. */
export const FAILURE_RUNS_PER_TYPE = 25;

/**
 * Impact of each failure type between `fromMs` and `toMs`, with the run count for the period of the same length
 * just before it, runs per hour (spans up to two days) or per day for each type, and its newest runs. The row with an empty
 * failureType holds runs with no failure type (most of them did not fail), so shares can be taken of all runs.
 * `pending` counts the runs these figures do not cover yet.
 */
export async function failureImpact(projectId: string, fromMs: number, toMs: number) {
  try {
    return await readFailureImpact(projectId, fromMs, toMs);
  } catch (error) {
    // The labelling sweep creates the labels table and its newest column; a page opened before that does it here.
    if (!/UNKNOWN_TABLE|UNKNOWN_IDENTIFIER/.test(String(error))) throw error;
    await ensureRunLabelsTable();
    return readFailureImpact(projectId, fromMs, toMs);
  }
}

async function readFailureImpact(projectId: string, fromMs: number, toMs: number) {
  const span = Math.max(1, toMs - fromMs);
  const at = (ms: number) => `toDateTime(${Math.floor(ms / 1000)})`;
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= ${at(fromMs - span)} AND createdAt < ${at(toMs)}`;
  const cur = `createdAt >= ${at(fromMs)}`;
  const bucket = span <= 2 * 86_400_000 ? "toStartOfHour(createdAt)" : "toStartOfDay(createdAt)";
  const num = (value: unknown) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
  const [types, series, runs, pending] = await Promise.all([
    // Aliases differ from the column names: ClickHouse would otherwise read `replied` inside a later aggregate as the alias.
    tinybirdRows<Record<string, string | number>>(`
      SELECT failureType, countIf(${cur}) AS runCount, countIf(${cur} AND status = 'failed') AS failedRunCount, countIf(${cur} AND status = 'recovered') AS recoveredRuns,
        uniqExactIf(endUserId, ${cur} AND endUserId != '') AS userCount, countIf(${cur} AND replied = 1) AS repliedRuns,
        countIf(${cur} AND replied = 1 AND frustrated = 1) AS frustratedRuns, sumIf(costUsd, ${cur}) AS totalCost,
        sumIf(wastedAfterFailureUsd, ${cur}) AS wastedCost, avgIf(timeToFailMs, ${cur} AND timeToFailMs > 0) AS meanTimeToFail,
        countIf(NOT ${cur}) AS previousRunCount
      FROM run_labels FINAL WHERE ${scope} GROUP BY failureType ORDER BY runCount DESC, failureType`),
    tinybirdRows<{ bucket: string; failureType: string; runs: string | number }>(`
      SELECT ${bucket} AS bucket, failureType, count() AS runs FROM run_labels FINAL
      WHERE ${scope} AND ${cur} AND failureType != '' GROUP BY bucket, failureType ORDER BY bucket, failureType`),
    tinybirdRows<{ failureType: string; runId: string; startedAt: string; status: string; endUserId: string; evidenceSpanId: string; evidence: string; costUsd: string | number }>(`
      SELECT failureType, runId, toString(createdAt) AS startedAt, status, endUserId, evidenceSpanId, evidence, costUsd FROM run_labels FINAL
      WHERE ${scope} AND ${cur} AND failureType != '' ORDER BY createdAt DESC, runId LIMIT ${FAILURE_RUNS_PER_TYPE} BY failureType`),
    readPendingLabels(projectId, fromMs, toMs),
  ]);
  return {
    pending,
    types: types.map((row) => ({
      failureType: String(row.failureType), runs: num(row.runCount), failed: num(row.failedRunCount), recovered: num(row.recoveredRuns), users: num(row.userCount),
      replied: num(row.repliedRuns), frustrated: num(row.frustratedRuns), costUsd: num(row.totalCost),
      wastedAfterFailureUsd: num(row.wastedCost), avgTimeToFailMs: num(row.meanTimeToFail), previousRuns: num(row.previousRunCount),
    })),
    series: series.map((row) => ({ bucket: String(row.bucket), failureType: row.failureType, runs: num(row.runs) })),
    runs: runs.map(({ evidenceSpanId, ...row }): FailureRun => ({ ...row, stepId: evidenceSpanId, costUsd: num(row.costUsd) })),
  };
}

export type MapNode = { id: string; kind: string; name: string; count: number; traces: number; errors: number; p50LatencyMs: number };
export type MapEdge = { source: string; target: string; count: number; back?: number; errors: number; traces: number; errorRate: number; p50LatencyMs: number };
export const MAP_NODE_LIMIT = 40;
export const MAP_EDGE_LIMIT = 100;
type FlowRow = { runId: string; steps: Array<[string, string, string, string, number, number, number, number]> };

/** Stream one run at a time: no raw span payloads or whole-range arrays are held in the server. */
async function* flowRuns(projectId: string, filters: TraceListFilters) {
  const { where, having } = traceListClauses(projectId, filters);
  const sql = `SELECT runId, groupArray(tuple(spanId, parentSpanId, spanType, ${STEP_NAME}, latencyMs, costUsd, toUnixTimestamp(createdAt) * 1000 + ${START_MS_EXPR}, toUInt8(${IS_ERROR}))) AS steps
    FROM spans WHERE ${withoutFinishedNotesSql(where)} AND runId IN (${matchingRunIds(where, having)}) GROUP BY runId ORDER BY min(createdAt), runId`;
  const convert = (row: FlowRow) => ({ runId: row.runId, steps: row.steps.map(([id, parentSpanId, type, name, latencyMs, costUsd, startedAt, failed]): FlowStep => ({ id, parentSpanId, type, name, latencyMs: Number(latencyMs), costUsd: Number(costUsd), startedAt: Number(startedAt), failed: Boolean(failed) })) });
  if (!CLICKHOUSE_URL) {
    for (const row of await tinybirdRows<FlowRow>(sql)) yield convert(row);
    return;
  }
  const response = await analyticsSql(sql, { format: "JSONEachRow" });
  if (!response.ok || !response.body) throw new Error(`Flow query failed (${response.status})`);
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      let newline: number;
      while ((newline = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, newline); pending = pending.slice(newline + 1);
        if (line.trim()) yield convert(JSON.parse(line) as FlowRow);
      }
      if (done) break;
    }
    if (pending.trim()) yield convert(JSON.parse(pending) as FlowRow);
  } finally { await reader.cancel(); }
}

const TOPIC_CACHE_TTL_SECONDS = 60;

/** Run ids of a topic kept for a minute per project, filters and topic; computed directly when Redis is not configured. */
async function cachedTopicMembers(projectId: string, filters: TraceListFilters, compute: () => Promise<{ runIds: string[]; sampled: boolean }>) {
  // Paging and sorting do not change which traces belong to a topic.
  const scope = { ...filters, page: undefined, pageSize: undefined, sort: undefined, direction: undefined };
  const key = `topic-runs:${projectId}:${createHash("sha256").update(JSON.stringify(scope)).digest("hex")}`;
  const hit = await getJsonCache<{ runIds: string[]; sampled: boolean; meta?: { updatedAt: number } }>(key);
  if (hit && Array.isArray(hit.runIds)) return { runIds: hit.runIds, sampled: hit.sampled === true };
  const value = await compute();
  await setJsonCache(key, { ...value, meta: { updatedAt: Date.now() } }, TOPIC_CACHE_TTL_SECONDS);
  return value;
}

/** Resolve an arrow to traces with the shared caller/return rules before list, facets and stats run. */
export async function resolveTraceFlowFilters(projectId: string, filters: TraceListFilters): Promise<TraceListFilters> {
  let resolved = filters;
  if (filters.edge) {
    const ids: string[] = [], wanted = flowPairId(filters.edge.from, filters.edge.to);
    for await (const run of flowRuns(projectId, { fromMs: filters.fromMs, toMs: filters.toMs })) {
      if (flowGraph(run.steps, false).edges.some((edge) => flowPairId(edge.source, edge.target) === wanted)) ids.push(run.runId);
    }
    resolved = { ...resolved, flowRunIds: ids };
  }
  if (filters.topic) {
    // Topics are grouped over the traces matching every other filter, the same input the topics endpoint reads.
    const members = await cachedTopicMembers(projectId, resolved, async () => {
      const { total, traces } = await traceTopicInputs(projectId, { ...resolved, topic: undefined });
      return { runIds: topicRunIds(traces, filters.topic!), sampled: total > traces.length };
    });
    resolved = { ...resolved, topicRunIds: members.runIds, topicSampled: members.sampled };
  }
  return resolved;
}

/** Every matching run contributes to one agent's Flow; node statistics stay exact in ClickHouse. */
export async function traceAgentMap(projectId: string, filters: TraceListFilters) {
  const { where, having } = traceListClauses(projectId, filters);
  const scope = `${withoutFinishedNotesSql(where)} AND runId IN (${matchingRunIds(where, having)})`;
  const rows = await tinybirdRows<MapNode & { totalNodes: number }>(`SELECT ${NODE_KEY} AS id, count() AS count, uniqExact(runId) AS traces, countIf(${IS_ERROR}) AS errors,
    quantileExact(0.5)(latencyMs) AS p50LatencyMs, count() OVER () AS totalNodes FROM spans WHERE ${scope}
    GROUP BY id ORDER BY count DESC, id LIMIT ${MAP_NODE_LIMIT - 2}`);
  if (!rows.length) return { nodes: [] as MapNode[], edges: [] as MapEdge[], totalNodes: 0, totalEdges: 0 };
  const stats = new Map(rows.map((row) => [row.id, row]));
  const order = new Map<string, MapNode>();
  const edges = new Map<string, FlowEdge>(), pairs = new Map<string, number>();
  let traces = 0;
  const marker = (id: string): MapNode => ({ id, kind: id, name: id === "__start__" ? "start" : "end", count: 0, traces: 0, errors: 0, p50LatencyMs: 0 });
  order.set("__start__", marker("__start__"));
  for await (const run of flowRuns(projectId, filters)) {
    traces++;
    const flow = flowGraph(run.steps, false);
    for (const item of flow.items) {
      const row = stats.get(item.key);
      if (row && !order.has(item.key)) order.set(item.key, { id: item.key, kind: item.type, name: item.name, count: Number(row.count), traces: Number(row.traces), errors: Number(row.errors), p50LatencyMs: Number(row.p50LatencyMs) });
    }
    const seen = new Set<string>();
    for (const edge of flow.edges) {
      if (![edge.source, edge.target].every((id) => stats.has(id) || id === "__start__" || id === "__end__")) continue;
      const current = edges.get(edge.id) ?? { ...edge, count: 0, errors: 0, traces: 0, latencies: [] };
      current.count += edge.count; current.errors += edge.errors; current.traces++; current.latencies.push(...edge.latencies); edges.set(edge.id, current);
      seen.add(flowPairId(edge.source, edge.target));
    }
    for (const pair of seen) pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
  }
  order.set("__end__", marker("__end__"));
  for (const key of ["__start__", "__end__"]) Object.assign(order.get(key)!, { count: traces, traces });
  const nodes = [...order.values()];
  const collapsed = collapseFlowReturns(nodes.map((node) => ({ key: node.id })), [...edges.values()], pairs);
  const mapped: MapEdge[] = collapsed.sort((a, b) => b.count + (b.back ?? 0) - a.count - (a.back ?? 0)).slice(0, MAP_EDGE_LIMIT).map((edge) => ({ source: edge.source, target: edge.target, count: edge.count, back: edge.back, errors: edge.errors, traces: edge.traces, errorRate: edge.errors / Math.max(1, edge.count + (edge.back ?? 0)), p50LatencyMs: median(edge.latencies) }));
  return { nodes, edges: mapped, totalNodes: Number(rows[0]?.totalNodes ?? 0) + 2, totalEdges: collapsed.length };
}

/** Most paths returned; the rest are counted in `totalPaths`. */
export const PATH_LIMIT = 20;
/** Longest path kept for grouping; longer runs group by their first steps. */
export const PATH_MAX_STEPS = 30;
export type AgentPath = {
  id: string; agent: string; steps: string[]; truncated: boolean;
  runs: number; share: number; successRate: number; p50DurationMs: number; p95DurationMs: number; avgCostUsd: number; totalCostUsd: number; unknownCostSteps?: number; sampleRunId: string;
};

/**
 * Batch number of each step in `ordered`. Steps that ran side by side share one: same parent, started within a second
 * of each other, and the step before had not finished. They have no fixed order, so the path lists them by name.
 * Pushing before popping keeps both lists the same length for a run with no steps to order.
 */
const PATH_BATCHES = `arrayCumSum(arrayMap((x, before) -> NOT (x.4 = before.4 AND x.1 < before.1 + greatest(1, least(1000, before.5))), ordered, arrayPopBack(arrayPushFront(ordered, ordered[1]))))`;

/**
 * One row per run with its path: the steps in start order (parallel steps by name, so a run always gets the same
 * path), repeats in a row folded into one, and the wrapping root step left out when the run has others.
 */
function pathRunsSql(where: string, having = "", closedEarlier?: string) {
  return `SELECT runId, agent, path, truncated, lower(hex(cityHash64(agent, arrayStringConcat(path, '\n')))) AS pathId, startedAt, durationMs, errorCount, recovered, running, totalCostUsd, unknownCostSteps FROM (
      SELECT * EXCEPT (ordered), arrayCompact(arrayMap(x -> x.2, arraySort((x, batch) -> (batch, x.2), ordered, ${PATH_BATCHES}))) AS full,
        arraySlice(full, 1, ${PATH_MAX_STEPS}) AS path, length(full) > ${PATH_MAX_STEPS} AS truncated
      FROM (
        SELECT runId, ${RUN_NAME} AS agent, min(createdAt) AS startedAt, ${DURATION_EXPR} AS durationMs, ${runOutcomeSql(closedEarlier)}, sum(costUsd) AS totalCostUsd, ${UNKNOWN_COST_STEPS}, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens,
          arraySort(groupArrayIf(tuple(toUnixTimestamp(createdAt) * 1000 + startMs, ${NODE_KEY}, parentSpanId = '', cityHash64(parentSpanId), latencyMs), NOT isStreamChunk AND spanType != 'run_end')) AS raw,
          if(arrayExists(x -> NOT x.3, raw), arrayFilter(x -> NOT x.3, raw), raw) AS ordered
        FROM ${uniqueSpans(withoutFinishedNotesSql(where), `*, ${START_MS_EXPR} AS startMs`)} GROUP BY runId ${having}))`;
}

/** Path id of one run, the same id the Tracing path filter uses, or null when the run has no steps. */
export async function pathIdOfRun(projectId: string, runId: string) {
  const [row] = await tinybirdRows<{ pathId: string }>(
    `SELECT pathId FROM (${pathRunsSql(`projectId = '${sqlString(projectId)}' AND runId = '${sqlString(runId)}'`)}) WHERE notEmpty(path) LIMIT 1`);
  return row?.pathId ?? null;
}

/** The most common step paths among the runs matching the filters, with how often each ends well, its speed and its cost. */
export async function traceAgentPaths(projectId: string, filters: TraceListFilters) {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const rows = await tinybirdRows<Omit<AgentPath, "share" | "successRate" | "totalCostUsd" | "unknownCostSteps"> & { pathCostUsd: number; pathUnknownSteps: number; succeeded: number; totalPaths: number; totalRuns: number }>(`
    SELECT pathId AS id, agent, path AS steps, max(truncated) AS truncated, count() AS runs, countIf(NOT ${FAILED_RUN}) AS succeeded,
      quantileExact(0.5)(durationMs) AS p50DurationMs, quantileExact(0.95)(durationMs) AS p95DurationMs,
      avg(totalCostUsd) AS avgCostUsd, sum(totalCostUsd) AS pathCostUsd, sum(unknownCostSteps) AS pathUnknownSteps, argMax(runId, startedAt) AS sampleRunId,
      count() OVER () AS totalPaths, sum(count()) OVER () AS totalRuns
    FROM (${pathRunsSql(where, having, closedEarlier)})
    WHERE notEmpty(path)
    GROUP BY id, agent, steps
    ORDER BY runs DESC, id
    LIMIT ${PATH_LIMIT}`);
  const totalRuns = Number(rows[0]?.totalRuns ?? 0);
  return {
    totalPaths: Number(rows[0]?.totalPaths ?? 0),
    totalRuns,
    paths: rows.map((row): AgentPath => ({
      id: row.id, agent: row.agent, steps: row.steps, truncated: Boolean(Number(row.truncated)), runs: Number(row.runs),
      share: Number(row.runs) / Math.max(1, totalRuns), successRate: Number(row.succeeded) / Math.max(1, Number(row.runs)),
      p50DurationMs: Number(row.p50DurationMs), p95DurationMs: Number(row.p95DurationMs),
      avgCostUsd: Number(row.avgCostUsd), totalCostUsd: Number(row.pathCostUsd), unknownCostSteps: Number(row.pathUnknownSteps), sampleRunId: row.sampleRunId,
    })),
  };
}

/** Most steps drawn per session in the Sessions list. */
export const SESSION_STRIP_STEPS = 24;
export const SESSION_STRIP_MAX_SESSIONS = 100;
export type SessionStripStep = { type: string; failed: boolean };

/** The latest steps of each listed session, oldest first, with each step's kind and whether it failed. */
export async function sessionStepStrips(projectId: string, sessionIds: string[]): Promise<Record<string, SessionStripStep[]>> {
  const ids = [...new Set(sessionIds)].slice(0, SESSION_STRIP_MAX_SESSIONS);
  if (ids.length === 0) return {};
  const list = ids.map((id) => `'${sqlString(id)}'`).join(",");
  const rows = await tinybirdRows<{ sessionId: string; steps: Array<[string, number | string]> }>(`
    SELECT sessionId, arrayReverse(groupArray(${SESSION_STRIP_STEPS})(tuple(${STEP_TYPE}, toUInt8(${IS_ERROR})))) AS steps
    FROM (SELECT sessionId, spanType, toolName, modelId, errorType, errorMessage, parentSpanId, createdAt FROM spans
      WHERE projectId = '${sqlString(projectId)}' AND sessionId IN (${list}) AND spanType NOT IN ('run_end') ORDER BY createdAt DESC)
    GROUP BY sessionId`);
  return Object.fromEntries(rows.map((row) => [row.sessionId, row.steps.map(([type, failed]) => ({ type, failed: Boolean(Number(failed)) }))]));
}

/** Most prompt versions returned per agent, newest first; the rest are counted in `totalVersions`. */
export const VERSION_LIMIT = 12;
/** Most agents returned, busiest first. */
export const VERSION_AGENT_LIMIT = 20;
export type PromptVersionPrompt = { id: string; step: string; preview: string };
export type PromptVersion = {
  id: string; number: number; startedAt: string; prompts: PromptVersionPrompt[];
  runs: number; successRate: number; p50DurationMs: number; avgCostUsd: number; unknownCostSteps?: number; sampleRunId: string;
};
export type AgentVersions = { agent: string; totalVersions: number; versions: PromptVersion[] };

// The instructions a model step was given: the system or developer message of a chat message list, the
// `instructions` of a responses call, or a top-level `system` field. Text blocks are joined into one string.
const PROMPT_RAW = `multiIf(
  JSONType(input) = 'Array', JSONExtractRaw(arrayFirst(m -> JSONExtractString(m, 'role') IN ('system', 'developer'), JSONExtractArrayRaw(input)), 'content'),
  JSONHas(input, 'system'), JSONExtractRaw(input, 'system'),
  JSONHas(input, 'instructions'), JSONExtractRaw(input, 'instructions'),
  JSONHas(input, 'messages'), JSONExtractRaw(arrayFirst(m -> JSONExtractString(m, 'role') IN ('system', 'developer'), JSONExtractArrayRaw(input, 'messages')), 'content'),
  '')`;
const PROMPT_TEXT = `multiIf(
  JSONType(promptRaw) = 'String', JSONExtractString(promptRaw),
  JSONType(promptRaw) = 'Array', arrayStringConcat(arrayMap(b -> if(JSONType(b) = 'String', JSONExtractString(b), JSONExtractString(b, 'text')), JSONExtractArrayRaw(promptRaw)), '\\n'),
  '')`;
// Ids, emails and numbers are blanked before hashing, so a prompt that only fills in a date, a user or an order
// number keeps one fingerprint. Any other edit to the wording gives a new one.
const PROMPT_ID = `lower(hex(cityHash64(trimBoth(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(promptText,
  '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}', '<email>'),
  '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '<id>'),
  '[0-9]+', '<n>'),
  '[[:space:]]+', ' ')))))`;

/**
 * One row per run: its agent, when it started, and the prompts its model steps were given. A prompt the SDK shortened is left out:
 * how much of it was kept depends on the messages after it, so the same prompt can look different in every call.
 */
function promptRunsSql(scope: string) {
  return `SELECT runId, ${RUN_NAME} AS agent, min(createdAt) AS startedAt,
      groupUniqArrayIf(tuple(promptId, stepName, preview), promptId != '') AS prompts
    FROM (
      SELECT runId, traceName, spanId, parentSpanId, createdAt, ${STEP_NAME} AS stepName, promptRaw, ${PROMPT_TEXT} AS promptText,
        if(trimBoth(promptText) = '' OR position(promptText, '… [truncated ') > 0, '', ${PROMPT_ID}) AS promptId, substring(promptText, 1, 240) AS preview
      FROM (SELECT *, if(position(input, '"role"') > 0 OR position(input, '"instructions"') > 0 OR position(input, '"system"') > 0, ${PROMPT_RAW}, '') AS promptRaw FROM spans WHERE ${scope})
    ) GROUP BY runId`;
}

/** Share of a step's later runs a new prompt must reach to count as a change, so a prompt used now and then (a fallback, a retry) does not. */
export const VERSION_MIN_SHARE = 0.3;

/**
 * The prompts that start a version, with the step that uses them. The prompts of an agent's first run in the range
 * start its first version. After that, a prompt starts a new version when its step had run with another prompt
 * before, and it then ran in at least 2 runs and VERSION_MIN_SHARE of that step's runs since it was first seen.
 * A prompt that only fills in names or numbers keeps one fingerprint, and a step seen for the first time is not a change.
 */
function promptChangesSql(scope: string) {
  const runs = promptRunsSql(scope);
  return `SELECT agent, promptId, step, preview, firstSeen FROM (
      SELECT agent, tupleElement(p, 1) AS promptId, tupleElement(p, 2) AS step, argMin(tupleElement(p, 3), startedAt) AS preview, min(startedAt) AS firstSeen, uniqExact(runId) AS runs
      FROM (${runs}) ARRAY JOIN prompts AS p GROUP BY agent, promptId, step
    ) AS p
    INNER JOIN (
      SELECT agent, step, groupArray(startedAt) AS starts FROM (SELECT DISTINCT agent, runId, startedAt, tupleElement(p, 2) AS step FROM (${runs}) ARRAY JOIN prompts AS p) GROUP BY agent, step
    ) AS s USING (agent, step)
    INNER JOIN (SELECT agent, min(startedAt) AS agentFirst FROM (${runs}) WHERE notEmpty(prompts) GROUP BY agent) AS a USING agent
    WHERE firstSeen = agentFirst OR (arrayExists(t -> t < firstSeen, starts) AND runs >= 2 AND runs >= ${VERSION_MIN_SHARE} * arrayCount(t -> t >= firstSeen, starts))`;
}

/**
 * One row per run with the prompt version it ran on: every run from a change until the next belongs to that
 * version. Versions are worked out from the time range alone, so other filters never move them.
 */
function versionRunsSql(scope: string) {
  return `SELECT runId, agent, startedAt, arrayCount(t -> t <= startedAt, changes) AS versionNumber, changes[versionNumber] AS versionStart,
      lower(hex(cityHash64(agent, versionStart))) AS versionId
    FROM (${promptRunsSql(scope)}) AS r
    INNER JOIN (SELECT agent, arraySort(groupUniqArray(firstSeen)) AS changes FROM (${promptChangesSql(scope)}) GROUP BY agent) AS c USING agent
    WHERE versionNumber > 0`;
}

/** Each agent's prompt versions in the range, newest first, with how the runs matching the filters did on each. */
export async function traceAgentVersions(projectId: string, filters: TraceListFilters): Promise<AgentVersions[]> {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const scope = rangeScope(projectId, filters);
  const rows = await tinybirdRows<{ agent: string; versionId: string; versionNumber: number | string; versionStart: number | string; runs: number | string; succeeded: number | string; p50DurationMs: number | string; avgCostUsd: number | string; unknownCostSteps: number | string; sampleRunId: string; totalVersions: number | string; agentRuns: number | string }>(`
    SELECT v.agent AS agent, versionId, versionNumber, toUnixTimestamp(versionStart) AS versionStart,
      countIf(m.runId != '') AS runs, countIf(m.runId != '' AND NOT (m.errorCount > 0 AND NOT m.recovered AND NOT m.running)) AS succeeded,
      quantileExactIf(0.5)(m.durationMs, m.runId != '') AS p50DurationMs, avgIf(m.totalCostUsd, m.runId != '') AS avgCostUsd, sumIf(m.unknownCostSteps, m.runId != '') AS unknownCostSteps,
      argMaxIf(v.runId, v.startedAt, m.runId != '') AS sampleRunId,
      max(versionNumber) OVER (PARTITION BY v.agent) AS totalVersions, sum(countIf(m.runId != '')) OVER (PARTITION BY v.agent) AS agentRuns
    FROM (${versionRunsSql(scope)}) AS v
    LEFT JOIN (SELECT runId, ${DURATION_EXPR} AS durationMs, ${runOutcomeSql(closedEarlier)}, sum(costUsd) AS totalCostUsd, ${UNKNOWN_COST_STEPS}, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens FROM ${uniqueSpans(where)} GROUP BY runId ${having}) AS m ON v.runId = m.runId
    GROUP BY agent, versionId, versionNumber, versionStart
    ORDER BY agentRuns DESC, agent, versionNumber DESC
    LIMIT ${VERSION_LIMIT} BY agent
    SETTINGS join_use_nulls = 0`);
  const prompts = rows.length ? await tinybirdRows<{ agent: string; firstSeen: number | string; id: string; step: string; preview: string }>(`
    SELECT agent, toUnixTimestamp(firstSeen) AS firstSeen, promptId AS id, step, preview FROM (${promptChangesSql(scope)}) ORDER BY step, id`) : [];
  const promptsAt = new Map<string, PromptVersionPrompt[]>();
  for (const { agent, firstSeen, id, step, preview } of prompts) {
    const key = `${agent}\n${Number(firstSeen)}`;
    promptsAt.set(key, [...(promptsAt.get(key) ?? []), { id, step, preview }]);
  }
  const byAgent = new Map<string, AgentVersions>();
  for (const row of rows) {
    const agent = byAgent.get(row.agent) ?? { agent: row.agent, totalVersions: Number(row.totalVersions), versions: [] };
    if (!byAgent.has(row.agent)) {
      if (byAgent.size >= VERSION_AGENT_LIMIT) continue;
      byAgent.set(row.agent, agent);
    }
    const runs = Number(row.runs);
    agent.versions.push({
      id: row.versionId, number: Number(row.versionNumber), startedAt: new Date(Number(row.versionStart) * 1000).toISOString(),
      prompts: promptsAt.get(`${row.agent}\n${Number(row.versionStart)}`) ?? [],
      runs, successRate: runs ? Number(row.succeeded) / runs : 0, p50DurationMs: runs ? Number(row.p50DurationMs) : 0, avgCostUsd: runs ? Number(row.avgCostUsd) : 0, unknownCostSteps: Number(row.unknownCostSteps ?? 0), sampleRunId: row.sampleRunId,
    });
  }
  return [...byAgent.values()];
}

export type FacetCounts = Partial<Record<FacetKey, Array<{ value: string; traces: number }>>>;

/**
 * For every filter field, its values with the number of matching traces. Each field is counted with all the
 * other filters applied but not its own, so ticking more values of one field shows what they would add.
 */
export async function traceFacets(projectId: string, filters: TraceListFilters): Promise<FacetCounts> {
  // Each field counts traces with every filter applied except its own. Fields that end up with the same filters
  // (all of them, when no checkbox is ticked) share one scan instead of reading the steps once per field.
  const groups = new Map<string, { where: string; having: string; keys: FacetKey[] }>();
  for (const key of FACET_KEYS) {
    const others: TraceListFilters = { ...filters, facets: { ...filters.facets, [key]: undefined } };
    const { where, having } = traceListClauses(projectId, others);
    const id = `${where}\n${having}`;
    const group = groups.get(id) ?? { where, having, keys: [] };
    group.keys.push(key);
    groups.set(id, group);
  }
  const parts = [...groups.values()].map((group) => facetScanSql(group.where, group.having, group.keys));
  const rows = await tinybirdRows<{ field: FacetKey; value: string; traces: number | string }>(parts.join("\nUNION ALL\n"));
  const out: FacetCounts = {};
  for (const row of rows) (out[row.field] ??= []).push({ value: row.value, traces: Number(row.traces) });
  for (const list of Object.values(out)) list?.sort((a, b) => b.traces - a.traces || a.value.localeCompare(b.value));
  return out;
}

/**
 * Top 100 values per field, counted in traces, from one pass over the matching steps. Every step contributes one
 * (field, value) pair per field and one per tag. Without HAVING filters every step that matches `where` belongs to a
 * matching trace, so the trace filter is only added when HAVING can drop traces.
 */
export function facetScanSql(where: string, having: string, keys: readonly FacetKey[]) {
  const columns = keys.filter((key) => key !== "tag").map((key) => `('${key}', ${key})`);
  const tags = keys.includes("tag") ? "arrayMap(tag -> ('tag', tag), tags)" : null;
  const pairs = tags ? (columns.length ? `arrayConcat([${columns.join(", ")}], ${tags})` : tags) : `[${columns.join(", ")}]`;
  const scope = having ? `${where} AND runId IN (${matchingRunIds(where, having)})` : where;
  return `SELECT field, value, traces FROM (
      SELECT facet.1 AS field, facet.2 AS value, uniqExact(runId) AS traces
      FROM spans ARRAY JOIN ${pairs} AS facet
      WHERE ${withoutFinishedNotesSql(scope)} AND facet.2 != ''
      GROUP BY field, value)
    ORDER BY field, traces DESC, value LIMIT 100 BY field`;
}

/** Distinct values per filterable field for the filter sidebar. */
export async function traceFilterOptions(projectId: string, fromMs: number, toMs: number) {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND createdAt <= toDateTime(${Math.ceil(toMs / 1000)})`;
  const rows = await tinybirdRows<Record<string, string[]>>(`
    SELECT
      arraySlice(groupUniqArrayIf(traceName, traceName != ''), 1, 200) AS traceName,
      arraySlice(groupUniqArrayIf(spans.modelId, spans.modelId != ''), 1, 200) AS modelId,
      arraySlice(groupUniqArrayIf(environment, environment != ''), 1, 50) AS environment,
      arraySlice(groupUniqArrayIf(release, release != ''), 1, 100) AS release,
      arraySlice(groupUniqArrayIf(endUserId, endUserId != ''), 1, 200) AS endUserId,
      arraySlice(groupUniqArrayIf(sessionId, sessionId != ''), 1, 200) AS sessionId,
      arraySlice(groupUniqArrayArray(tags), 1, 200) AS tag
    FROM spans WHERE ${scope}`);
  const first = rows[0] ?? {};
  return Object.fromEntries(Object.entries(first).map(([key, values]) => [key, [...(values ?? [])].sort()])) as Record<string, string[]>;
}

/**
 * Get orchestration savings summary for a project.
 * Returns calls retried, calls fell back, calls blocked, and estimated cost savings.
 */
export async function getOrchestrationSavings(projectId: string, days = 30) {
  const safeDays = clampDays(days);
  const sql = `
    SELECT
      countIf(
        JSONExtractBool(metadata, 'orchestrationWillRetry') = 1
      ) AS callsRetried,
      countIf(
        JSONExtractBool(metadata, 'orchestrationIsFallback') = 1
          AND JSONExtractBool(metadata, 'orchestrationFinal') = 1
      ) AS callsFellBack,
      countIf(
        JSONExtractBool(metadata, 'orchestrationBlocked') = 1
      ) AS callsBlocked,
      sumIf(
        costUsd,
        JSONExtractBool(metadata, 'orchestrationIsFallback') = 1
          AND JSONExtractBool(metadata, 'orchestrationFinal') = 1
      ) AS fallbackCostUsd,
      sumIf(
        costUsd,
        JSONExtractBool(metadata, 'orchestrationIsFallback') = 0
          AND ${STEP_TYPE} = 'llm'
      ) AS primaryCostUsd
    FROM spans
    WHERE projectId = '${sqlString(projectId)}'
      AND createdAt >= now() - INTERVAL ${safeDays} DAY
      AND JSONHas(metadata, 'orchestrationAttempt')
  `;
  const res = await analyticsSql(sql);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  const row = data.data?.[0] ?? {
    callsRetried: 0,
    callsFellBack: 0,
    callsBlocked: 0,
    fallbackCostUsd: 0,
    primaryCostUsd: 0,
  };

  return {
    callsRetried: Number(row.callsRetried) || 0,
    callsFellBack: Number(row.callsFellBack) || 0,
    callsBlocked: Number(row.callsBlocked) || 0,
    fallbackCostUsd: Number(row.fallbackCostUsd) || 0,
    primaryCostUsd: Number(row.primaryCostUsd) || 0,
    totalOrchestratedCalls:
      (Number(row.callsRetried) || 0) +
      (Number(row.callsFellBack) || 0) +
      (Number(row.callsBlocked) || 0),
  };
}

/**
 * Get fail-open rate for a project over the last N days.
 * Returns total orchestrations, fail-open count, and rate.
 */
export async function getFailOpenRate(projectId: string, days = 7) {
  const safeDays = Math.min(Math.max(Math.floor(days), 1), 365);
  const res = await analyticsSql(`SELECT projectId, countIf(JSONExtractBool(metadata, 'orchestrationFailOpen') = 1) AS failOpenCount, count() AS totalOrchestrations
        FROM spans WHERE projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL ${safeDays} DAY
          AND metadata != '' AND JSONHas(metadata, 'orchestrationFailOpen') GROUP BY projectId`);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Analytics query failed: ${res.status} ${body}`);
  }
  const data = await res.json();
  const row = data.data?.[0] ?? {
    totalOrchestrations: 0,
    failOpenCount: 0,
  };

  const total = Number(row.totalOrchestrations) || 0;
  const failOpen = Number(row.failOpenCount) || 0;

  return {
    totalOrchestrations: total,
    failOpenCount: failOpen,
    failOpenRate: total > 0 ? failOpen / total : 0,
    elevated: total >= 10 && failOpen / total > 0.05,
  };
}

export interface SpanRow {
  spanId: string;
  runId: string;
  projectId: string;
  spanType: string;
  input: string;
  output: string;
  attachments: string;
  latencyMs: number;
  costUsd: number;
  modelId: string;
  toolName: string;
  parentSpanId: string;
  metadata: Record<string, unknown>;
  sessionId: string;
  endUserId: string;
  environment: string;
  release: string;
  tags: string[];
  traceName: string;
  inputTokens: number;
  outputTokens: number;
  ttftMs: number;
  retryCount: number;
  errorType: string;
  errorMessage: string;
  isStreamChunk: boolean;
  streamSequence: number;
  streamFinal: boolean;
  payloadFormat: string;
  stackTrace: string;
  timedOut: boolean;
  timeoutMs: number;
  createdAt: string;
}

export type ComparisonGroup = {
  key: string; runs: number; failedRuns: number; avgCostUsd: number; unknownCostSteps?: number; p50DurationMs: number; p95DurationMs: number; avgSteps: number;
};
export const COMPARISON_DIMENSIONS = { model: `argMaxIf(modelId, costUsd, modelId != '')`, release: `anyIf(release, release != '')` } as const;
export type ComparisonDimension = keyof typeof COMPARISON_DIMENSIONS;

/** Runs grouped by their main model or release: how many, how often they fail, what they cost and how long they take. */
export async function traceGroupComparison(projectId: string, filters: TraceListFilters, by: ComparisonDimension) {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const rows = await tinybirdRows<Record<keyof ComparisonGroup | "unknownSteps" | "totalGroups", number | string>>(`
    SELECT key, count() AS runs, countIf(${FAILED_RUN}) AS failedRuns, avg(totalCostUsd) AS avgCostUsd, sum(unknownCostSteps) AS unknownSteps,
      quantileExact(0.5)(durationMs) AS p50DurationMs, quantileExact(0.95)(durationMs) AS p95DurationMs, avg(spanCount) AS avgSteps, count() OVER () AS totalGroups
    FROM (SELECT runId, ${COMPARISON_DIMENSIONS[by]} AS key, ${DURATION_EXPR} AS durationMs, ${runOutcomeSql(closedEarlier)}, sum(costUsd) AS totalCostUsd, ${UNKNOWN_COST_STEPS}, count() AS spanCount
      FROM ${uniqueSpans(where)} GROUP BY runId ${having})
    WHERE key != ''
    GROUP BY key ORDER BY runs DESC, key LIMIT 12`);
  return rows.map((row): ComparisonGroup => ({
    key: String(row.key), runs: Number(row.runs), failedRuns: Number(row.failedRuns), avgCostUsd: Number(row.avgCostUsd), unknownCostSteps: Number(row.unknownSteps),
    p50DurationMs: Number(row.p50DurationMs), p95DurationMs: Number(row.p95DurationMs), avgSteps: Number(row.avgSteps),
  }));
}

/** Runs per agent (trace name) in the range: failures, cost and duration percentiles, busiest first. */
export async function traceAgentTable(projectId: string, filters: TraceListFilters, limit = AGENT_TABLE_LIMIT): Promise<AgentRow[]> {
  const { where, having, closedEarlier } = traceListClauses(projectId, filters);
  const rows = await tinybirdRows<Record<keyof AgentRow, number | string>>(`
    SELECT name, count() AS runs, countIf(${FAILED_RUN}) AS failedRuns, sum(totalCostUsd) AS costUsd,
      quantileExact(0.5)(durationMs) AS p50DurationMs, quantileExact(0.99)(durationMs) AS p99DurationMs
    FROM (SELECT runId, ${RUN_NAME} AS name, ${DURATION_EXPR} AS durationMs, ${runOutcomeSql(closedEarlier)}, sum(costUsd) AS totalCostUsd
      FROM ${uniqueSpans(where)} GROUP BY runId ${having}) AS agentRuns
    WHERE name != ''
    GROUP BY name ORDER BY runs DESC, name LIMIT ${Math.max(1, Math.floor(limit))}`);
  return rows.map((row): AgentRow => ({
    name: String(row.name), runs: Number(row.runs), failedRuns: Number(row.failedRuns), costUsd: Number(row.costUsd),
    p50DurationMs: Number(row.p50DurationMs), p99DurationMs: Number(row.p99DurationMs),
  }));
}

export type StepListRow = {
  spanId: string; runId: string; name: string; type: string; traceName: string; modelId: string; createdAt: string;
  latencyMs: number; costUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number; errorType: string; errorMessage: string;
  calls: number; errors: number; p50LatencyMs: number; p95LatencyMs: number;
};
const STEP_SORT: Record<string, string> = { startedAt: "createdAt", name: "name", type: "type", trace: "traceName", model: "modelId", latency: "latencyMs", cost: "costUsd", tokens: "inputTokens + outputTokens", errors: "errors", errorRate: "errors / greatest(calls, 1)", calls: "calls", p95: "p95LatencyMs" };
export function validStepSort(value?: string | null) { return value && Object.hasOwn(STEP_SORT, value) ? value : "startedAt"; }
function stepsWhere(projectId: string, filters: TraceListFilters, excluding?: FacetKey) {
  // Step filters apply to actual steps, not all siblings of a matching trace.
  const { where } = traceListClauses(projectId, { ...filters, facets: {}, query: undefined, status: "all", minTokens: undefined, maxTokens: undefined, minLatencyMs: undefined, maxLatencyMs: undefined, minCostUsd: undefined, maxCostUsd: undefined });
  const clauses = [withoutFinishedNotesSql(where)];
  for (const key of FACET_KEYS) {const values=filters.facets?.[key];if(key!==excluding && values?.length)clauses.push(facetCondition(key,values));}
  if(filters.query) {const q=sqlString(filters.query);clauses.push(`(${["spanId","runId","traceName","toolName","modelId","input","output","errorMessage"].map(column=>`positionCaseInsensitive(${column}, '${q}') > 0`).join(" OR ")})`);}
  if(filters.status==="error")clauses.push(IS_ERROR);
  if(filters.status==="healthy")clauses.push(`NOT ${IS_ERROR}`);
  if(filters.minLatencyMs!==undefined)clauses.push(`latencyMs >= ${Number(filters.minLatencyMs)}`);
  if(filters.maxLatencyMs!==undefined)clauses.push(`latencyMs <= ${Number(filters.maxLatencyMs)}`);
  if(filters.minCostUsd!==undefined)clauses.push(`costUsd >= ${Number(filters.minCostUsd)}`);
  if(filters.maxCostUsd!==undefined)clauses.push(`costUsd <= ${Number(filters.maxCostUsd)}`);
  if(filters.minTokens!==undefined)clauses.push(`inputTokens + outputTokens >= ${Number(filters.minTokens)}`);
  if(filters.maxTokens!==undefined)clauses.push(`inputTokens + outputTokens <= ${Number(filters.maxTokens)}`);
  return clauses.join(" AND ");
}
/** The columns the grouped step list aggregates, besides the unknown-cost flag from metadata; input and output text is never read for it. */
export const GROUPED_STEP_COLUMNS = "spanId, runId, spanType, toolName, modelId, traceName, errorType, createdAt, latencyMs, costUsd, inputTokens, outputTokens";
export async function traceSteps(projectId: string, filters: TraceListFilters, grouped = false, withFacets = false) {
  const where=stepsWhere(projectId,filters), page=Math.max(0,Math.floor(filters.page??0)), pageSize=Math.min(200,Math.max(10,Math.floor(filters.pageSize??50)));
  const sort=validStepSort(filters.sort), dir=filters.direction==="asc"?"ASC":"DESC";
  const qualify = (sql: string) => sql.replace(/\b(spanType|errorType|toolName|modelId|traceName)\b/g, "source.$1");
  const query=grouped ? `SELECT ${qualify(STEP_TYPE)} AS type, ${qualify(STEP_NAME)} AS name, argMin(source.spanId, tuple(source.createdAt,source.spanId)) AS spanId, argMin(source.runId, tuple(source.createdAt,source.spanId)) AS runId,
    any(source.traceName) AS traceName, any(source.modelId) AS modelId, min(source.createdAt) AS createdAt, count() AS calls, countIf(${qualify(IS_ERROR)}) AS errors, quantileExact(0.5)(source.latencyMs) AS latencyMs,
    latencyMs AS p50LatencyMs, quantileExact(0.95)(source.latencyMs) AS p95LatencyMs, sum(source.costUsd) AS costUsd, sum(source.unknownCost) AS unknownCostSteps, sum(source.inputTokens) AS inputTokens, sum(source.outputTokens) AS outputTokens, '' AS errorType, '' AS errorMessage
    FROM (SELECT ${GROUPED_STEP_COLUMNS}, ${UNKNOWN_COST} AS unknownCost FROM ${uniqueSpans(where)}) AS source GROUP BY type,name` : `SELECT spanId,runId,${STEP_TYPE} AS type,${STEP_NAME} AS name,traceName,modelId,createdAt,latencyMs,costUsd,toUInt8(${UNKNOWN_COST}) AS unknownCostSteps,inputTokens,outputTokens,errorType,substring(errorMessage,1,280) AS errorMessage,1 AS calls,toUInt8(${IS_ERROR}) AS errors,latencyMs AS p50LatencyMs,latencyMs AS p95LatencyMs FROM ${uniqueSpans(where)}`;
  const facetKeys: FacetKey[]=["traceName","spanType","toolName","modelId","environment","errorType"];
  const [rows,totals,stats,facets]=await Promise.all([
    tinybirdRows<StepListRow>(`SELECT * FROM (${query}) ORDER BY ${STEP_SORT[sort]} ${dir}, runId, spanId LIMIT ${pageSize} OFFSET ${page*pageSize}`),
    tinybirdRows<{total:number}>(`SELECT count() AS total FROM (${query})`),
    tinybirdRows<{steps:number; errors:number; totalCostUsd:number; p50LatencyMs:number; tokens:number}>(`SELECT count() AS steps,countIf(${IS_ERROR}) AS errors,sum(costUsd) AS totalCostUsd,${UNKNOWN_COST_STEPS},quantileExact(0.5)(latencyMs) AS p50LatencyMs,sum(inputTokens+outputTokens) AS tokens FROM ${uniqueSpans(where)}`),
    withFacets ? tinybirdRows<{field:FacetKey;value:string;steps:number}>(facetKeys.map(key=>`SELECT '${key}' AS field, ${key} AS value, count() AS steps FROM spans WHERE ${stepsWhere(projectId,filters,key)} AND ${key} != '' GROUP BY value ORDER BY steps DESC,value LIMIT 100`).join(" UNION ALL ")) : Promise.resolve(null),
  ]);
  return {rows:rows.map(row=>({...row,...Object.fromEntries(["latencyMs","costUsd","unknownCostSteps","inputTokens","outputTokens","calls","errors","p50LatencyMs","p95LatencyMs"].map(key=>[key,Number(row[key as keyof StepListRow]??0)]))})),total:Number(totals[0]?.total??0),stats:Object.fromEntries(Object.entries(stats[0]??{}).map(([k,v])=>[k,Number(v)])),facets,page,pageSize,grouped};
}

/**
 * One page of raw rows for a project data export, oldest first. Steps are put in exact start order within the page only:
 * sorting by the milliseconds in the query would read the whole project's metadata for every page.
 */
export async function exportAnalyticsPage(table: "spans" | "evaluation_scores", projectId: string, offset: number, limit = 2000) {
  const order = table === "spans" ? "createdAt, spanId" : "createdAt, scoreId";
  const res = await analyticsSql(`SELECT * FROM ${table} WHERE projectId = '${sqlString(projectId)}' ORDER BY ${order} LIMIT ${Math.floor(limit)} OFFSET ${Math.floor(offset)}`);
  if (!res.ok) throw new Error(`Analytics export failed: ${res.status}`);
  const rows = ((await res.json()).data ?? []) as Record<string, unknown>[];
  return table === "spans" ? inStartOrder((rows as unknown as SpanRow[]).map(restorePrecision)) as unknown as typeof rows : rows;
}

/** Permanently removes every analytics row that belongs to a project. */
export async function deleteProjectAnalytics(projectId: string) {
  const condition = `projectId = '${sqlString(projectId)}'`;
  for (const table of ["spans", "evaluation_scores", "run_labels"] as const) {
    const res = await fetch(`${requireClickhouseUrl()}/?${new URLSearchParams({ database: CLICKHOUSE_DATABASE })}`, {
      method: "POST", headers: clickhouseHeaders(), body: `ALTER TABLE ${table} DELETE WHERE ${condition}`, cache: "no-store",
    });
    if (!res.ok && !(await missingLabelsTable(table, res))) throw new Error(`Could not delete ${table}: ${res.status}`);
  }
}

/** The end users, sessions or run whose traces someone asked to have deleted. */
export type ErasureSubject = { kind: "endUser" | "session" | "run"; values: readonly string[] };
const SUBJECT_COLUMNS = { endUser: "endUserId", session: "sessionId", run: "runId" } as const;
// Lists of ids can pass ClickHouse's default 256 KiB query size.
const LONG_QUERY = { max_query_size: "8388608" };
const sqlList = (values: readonly string[]) => values.map((value) => `'${sqlString(value)}'`).join(",");

/** Matches the runs any of the subjects appears in. Ids are compared whole, so "user-1" never finds "user-10". */
function subjectScope(projectId: string, { kind, values }: ErasureSubject) {
  if (!values.length || values.some((value) => !value)) throw new Error("A deletion request needs a value");
  const project = `projectId = '${sqlString(projectId)}'`;
  const isSubject = `${SUBJECT_COLUMNS[kind]} IN (${sqlList(values)})`;
  return { project, isSubject, runs: `SELECT runId FROM spans WHERE ${project} AND ${isSubject}` };
}

export type SharedSession = { sessionId: string; endUserId?: string; traceName?: string; tags: string[]; traceCount: number; spanCount: number; totalCostUsd: number };

/**
 * Every run the end users or sessions appear in, with how many steps it holds in all, since whole runs are deleted,
 * and which of the ids it belongs to. `sessionIds` are the sessions that are empty once those runs are gone. Sessions
 * that also hold other runs are in `sharedSessions`, counted from only the runs that stay. A run is `recent` when one
 * of its steps is under ten minutes old, so more may be on the way.
 */
export async function findSubjectRuns(projectId: string, subject: ErasureSubject) {
  const { project, isSubject, runs } = subjectScope(projectId, subject);
  // No result column may be called sessionId or endUserId: ClickHouse would then read the filter as the result and refuse the query.
  const rows = await tinybirdRows<{ runId: string; matched: string[]; runSessions: string[]; steps: string | number; recent: string | number }>(
    `SELECT runId, groupUniqArrayIf(${SUBJECT_COLUMNS[subject.kind]}, ${isSubject}) AS matched, groupUniqArrayIf(sessionId, sessionId != '') AS runSessions, count() AS steps, max(createdAt) > now() - INTERVAL 10 MINUTE AS recent FROM spans WHERE ${project} AND runId IN (${runs}) GROUP BY runId ORDER BY runId`,
    LONG_QUERY,
  );
  const sessionIds = [...new Set(rows.flatMap((row) => row.runSessions))];
  const left = sessionIds.length ? await tinybirdRows<{ session: string; person: string; label: string; allTags: string[]; traces: string | number; steps: string | number; cost: number }>(
    `SELECT sessionId AS session, anyIf(endUserId, endUserId != '') AS person, argMinIf(traceName, createdAt, traceName != '') AS label, groupUniqArrayArray(50)(tags) AS allTags, uniqExact(runId) AS traces, count() AS steps, sum(costUsd) AS cost FROM spans WHERE ${project} AND sessionId IN (${sqlList(sessionIds)}) AND runId NOT IN (${runs}) GROUP BY session`,
    LONG_QUERY,
  ) : [];
  const shared = new Set(left.map((row) => row.session));
  return {
    runs: rows.map((row) => ({ runId: row.runId, steps: Number(row.steps), subjects: row.matched, recent: Number(row.recent) === 1 })),
    sessionIds: sessionIds.filter((id) => !shared.has(id)),
    sharedSessions: left.map((row): SharedSession => ({ sessionId: row.session, endUserId: row.person || undefined, traceName: row.label || undefined, tags: row.allTags, traceCount: Number(row.traces), spanCount: Number(row.steps), totalCostUsd: Number(row.cost) })),
  };
}

/** The error groups the failed steps of those runs belong to: AI explanations are saved per group. */
export async function findSubjectErrorGroups(projectId: string, subject: ErasureSubject) {
  const { project, runs } = subjectScope(projectId, subject);
  const rows = await tinybirdRows<{ errorGroup: string }>(
    `SELECT DISTINCT ${ERROR_GROUP_ID} AS errorGroup FROM spans WHERE ${project} AND runId IN (${runs}) AND (${IS_ERROR} OR timedOut)`,
    LONG_QUERY,
  );
  return rows.map((row) => row.errorGroup);
}

/**
 * Permanently removes every step and score of the listed runs. Whole runs go, not only the steps that carry the
 * user or session id, since a run's other steps hold the same conversation. Scores go first so a failure leaves
 * the steps, and the request can simply be repeated. Each delete is waited for, and labels go once more after the
 * steps, because the labelling job may have quoted a step again in between.
 */
export async function deleteRunAnalytics(projectId: string, runIds: readonly string[]) {
  if (!runIds.length) return;
  const params = new URLSearchParams({ database: CLICKHOUSE_DATABASE, mutations_sync: "1", ...LONG_QUERY });
  for (const [table, runColumn] of [["evaluation_scores", "traceId"], ["run_labels", "runId"], ["spans", "runId"], ["run_labels", "runId"]] as const) {
    const res = await fetch(`${requireClickhouseUrl()}/?${params}`, {
      method: "POST", headers: clickhouseHeaders(), body: `ALTER TABLE ${table} DELETE WHERE projectId = '${sqlString(projectId)}' AND ${runColumn} IN (${sqlList(runIds)})`, cache: "no-store",
    });
    if (!res.ok && !(await missingLabelsTable(table, res))) throw new Error(`Could not delete ${table}: ${res.status}`);
  }
}

/** Stores many span rows with one insert. The error's cause is the HTTP status: 400 when ClickHouse cannot read a value. */
export async function ingestSpanRows(spans: Array<Parameters<typeof ingestSpan>[0]>) {
  if (!spans.length) return;
  const res = await analyticsInsert("spans", spans.map(encodeSpan).join("\n") + "\n");
  if (!res.ok) throw new Error(`Span ingest failed (${analyticsBackend()}): ${res.status} ${await res.text()}`, { cause: res.status });
}

/**
 * A step the sample button stored. All three marks are needed: a real agent may name an environment "sample",
 * and nothing that only shares the name may be counted or removed as sample data.
 */
const SAMPLE_STEP = `environment = '${SAMPLE_ENVIRONMENT}' AND startsWith(runId, '${SAMPLE_RUN_PREFIX}') AND has(tags, '${SAMPLE_TAG}')`;

/** How many sample-data steps and how many steps in all a project holds. */
export async function sampleDataCounts(projectId: string) {
  const [row] = await tinybirdRows<{ sample: string | number; total: string | number }>(
    `SELECT countIf(${SAMPLE_STEP}) AS sample, count() AS total FROM spans WHERE projectId = '${sqlString(projectId)}'`,
  );
  return { sample: Number(row?.sample ?? 0), total: Number(row?.total ?? 0) };
}

/**
 * Removes the sample data and nothing else: its steps, and the failure labels and scores of runs made of sample
 * steps only. Labels carry no tags, so a run with any other step keeps its label and scores. Steps go last, so a
 * failure leaves them and the removal can simply be repeated.
 */
export async function deleteSampleData(projectId: string) {
  await ensureRunLabelsTable();
  const project = `projectId = '${sqlString(projectId)}'`;
  // Labels are looked at too, to clear the ones left behind when only the steps were removed.
  const runs = await tinybirdRows<{ runId: string }>(`
    SELECT DISTINCT runId FROM (
      SELECT runId FROM spans WHERE ${project} AND ${SAMPLE_STEP}
      UNION ALL
      SELECT runId FROM run_labels WHERE ${project} AND environment = '${SAMPLE_ENVIRONMENT}' AND startsWith(runId, '${SAMPLE_RUN_PREFIX}')
    ) WHERE runId NOT IN (SELECT runId FROM spans WHERE ${project} AND NOT (${SAMPLE_STEP}))`);
  const ids = runs.map((run) => `'${sqlString(run.runId)}'`).join(",");
  const deletes = [
    ...(ids ? [["run_labels", `runId IN (${ids})`], ["evaluation_scores", `traceId IN (${ids})`]] : []),
    ["spans", SAMPLE_STEP],
  ];
  for (const [table, condition] of deletes) {
    const res = await fetch(`${requireClickhouseUrl()}/?${new URLSearchParams({ database: CLICKHOUSE_DATABASE })}`, {
      method: "POST", headers: clickhouseHeaders(), cache: "no-store", body: `ALTER TABLE ${table} DELETE WHERE ${project} AND ${condition}`,
    });
    if (!res.ok) throw new Error(`Could not delete sample data from ${table}: ${res.status}`);
  }
}

/**
 * Removes analytics rows older than `days` days for the given projects, one delete per table however many
 * projects. Runs listed in `kept` are left alone (steps by runId, scores by the run they belong to), so a kept
 * run still opens after its history window.
 */
export async function purgeExpiredAnalytics(projectIds: string[], days: number, kept: readonly { projectId: string; runId: string }[] = []) {
  if (!projectIds.length) return;
  if (!Number.isInteger(days) || days < 1) throw new Error("Retention days must be a positive integer");
  const ids = projectIds.map((id) => `'${sqlString(id)}'`).join(",");
  const pairs = kept.map((run) => `('${sqlString(run.projectId)}','${sqlString(run.runId)}')`).join(",");
  // A long kept list can pass ClickHouse's default 256 KiB query size, so the limit is raised for those deletes.
  const params = new URLSearchParams({ database: CLICKHOUSE_DATABASE, ...(pairs ? { max_query_size: "8388608" } : {}) });
  for (const [table, runColumn] of [["spans", "runId"], ["evaluation_scores", "traceId"], ["run_labels", "runId"]] as const) {
    const condition = `projectId IN (${ids}) AND createdAt < now() - INTERVAL ${days} DAY${pairs ? ` AND (projectId, ${runColumn}) NOT IN (${pairs})` : ""}`;
    const res = await fetch(`${requireClickhouseUrl()}/?${params}`, {
      method: "POST", headers: clickhouseHeaders(), body: `ALTER TABLE ${table} DELETE WHERE ${condition}`, cache: "no-store",
    });
    if (!res.ok && !(await missingLabelsTable(table, res))) throw new Error(`Could not purge ${table}: ${res.status}`);
  }
}

/** Spend groups: a step column, or for repo the first `repo:<name>` tag a coding-agent plugin puts on its steps. */
export const COST_DIMENSIONS = {
  model: "modelId", tool: "toolName", user: "endUserId", agent: "traceName", session: "sessionId",
  repo: "arrayFirst(t -> startsWith(t, 'repo:'), tags)", release: "release", environment: "environment",
} as const;
export type CostDimension = keyof typeof COST_DIMENSIONS;
/** A user's or session's spend includes the steps under their run that do not repeat the id. */
const RUN_IDENTITY_DIMENSIONS = new Set<CostDimension>(["user", "session"]);
export type CostGroup = {
  key: string; calls: number; traces: number; costUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number; avgLatencyMs: number;
  /** Tools only: what the steps inside this tool's steps cost. That money is in the total through those steps, so never add it to one. */
  insideUsd?: number; insideUnknownSteps?: number;
};
const RANKED_ROWS = 25;
/** The page loads without the inside costs, and says so, when a very large project hits one of these. */
const INSIDE_LIMITS = { max_execution_time: "5", max_memory_usage: "1000000000" };

/**
 * Spend for every trace matching the filters: totals, the previous period of the same length, cost per bucket by model,
 * a ranked list per dimension and the most expensive traces. All of it comes from stored steps; nothing is estimated.
 */
export async function costBreakdown(projectId: string, filters: TraceListFilters, metaKey?: string) {
  const num = (value: unknown) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
  const scopeFor = (range: TraceListFilters) => {
    const { where, having } = traceListClauses(projectId, range);
    return having ? `${where} AND runId IN (${matchingRunIds(where, having)})` : where;
  };
  const scope = scopeFor(filters);
  const closedEarlier = closedEarlierSql(`projectId = '${sqlString(projectId)}'`, filters.fromMs);
  const length = filters.toMs - filters.fromMs;
  const before = scopeFor({ ...filters, fromMs: filters.fromMs - length, toMs: filters.fromMs - 1000 });
  const spanSeconds = Math.max(60, Math.floor(length / 1000));
  const bucketSeconds = [3600, 7200, 10800, 21600, 43200, 86400].find((size) => spanSeconds / size <= 120) ?? 86400;
  const dimensions = Object.entries(COST_DIMENSIONS) as Array<[CostDimension, string]>;

  const meta = metaKey ? metadataKey(metaKey) : null;
  const [totals, perTrace, previous, series, groups, top, metaRows, inside] = await Promise.all([
    tinybirdRows<Record<string, number>>(`SELECT sum(costUsd) AS totalCost, sum(inputTokens) AS totalInput, sum(outputTokens) AS totalOutput, uniqExact(runId) AS traces, (SELECT countIf(${FAILED_RUN}) FROM (SELECT runId, ${runOutcomeSql(closedEarlier)} FROM ${uniqueSpans(scope)} GROUP BY runId)) AS erroredTraces, count() AS steps,
      countIf(modelId != '') AS modelCalls, ${UNKNOWN_COST_STEPS} FROM ${uniqueSpans(scope)}`),
    tinybirdRows<Record<string, number>>(`SELECT quantileExact(0.5)(cost) AS p50, quantileExact(0.95)(cost) AS p95, max(cost) AS maxCost FROM (SELECT runId, sum(costUsd) AS cost FROM ${uniqueSpans(scope)} GROUP BY runId)`),
    tinybirdRows<Record<string, number>>(`SELECT sum(costUsd) AS totalCost, uniqExact(runId) AS traces, ${UNKNOWN_COST_STEPS} FROM ${uniqueSpans(before)}`),
    tinybirdRows<{ bucket: string; model: string; costUsd: number }>(`SELECT toStartOfInterval(createdAt, INTERVAL ${bucketSeconds} SECOND) AS bucket, modelId AS model, sum(costUsd) AS costUsd
      FROM ${uniqueSpans(scope)} GROUP BY bucket, model HAVING costUsd > 0 ORDER BY bucket LIMIT 5000`),
    tinybirdRows<CostGroup & { field: CostDimension }>(dimensions.map(([field, column]) => `SELECT '${field}' AS field, key, calls, traces, costUsd, unknownCostSteps, inputTokens, outputTokens, avgLatencyMs FROM (
      SELECT ${column} AS key, count() AS calls, uniqExact(runId) AS traces, sum(costUsd) AS costUsd, ${UNKNOWN_COST_STEPS}, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens, avg(latencyMs) AS avgLatencyMs
      FROM ${RUN_IDENTITY_DIMENSIONS.has(field) ? spansWithRunIdentity(scope, rangeScope(projectId, filters), `${column} != ''`) : uniqueSpans(`${scope} AND ${column} != ''`)} GROUP BY key ORDER BY costUsd DESC, calls DESC, key LIMIT ${field === "tool" ? 1000 : RANKED_ROWS})`).join(" UNION ALL ")),
    listTraces(projectId, { ...filters, sort: "cost", direction: "desc", page: 0, pageSize: 10 }),
    // Each trace takes the first value its steps carry for the key; traces without one land in "(unset)".
    meta ? tinybirdRows<CostGroup>(`SELECT if(value = '', '(unset)', value) AS key, sum(stepCount) AS calls, count() AS traces, sum(costUsd) AS costUsd, sum(unknownCostSteps) AS unknownCostSteps, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens, sum(latencySum) / greatest(sum(stepCount), 1) AS avgLatencyMs FROM (
      SELECT runId, ${metadataValueSql(meta)} AS value, count() AS stepCount, sum(costUsd) AS costUsd, ${UNKNOWN_COST_STEPS}, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens, sum(latencyMs) AS latencySum
      FROM ${uniqueSpans(scope)} GROUP BY runId) GROUP BY key ORDER BY costUsd DESC, calls DESC, key LIMIT ${RANKED_ROWS}`) : Promise.resolve([] as CostGroup[]),
    tinybirdRows<{ key: string; insideUsd: number; insideUnknownSteps: number }>(insideCostSql(scope), INSIDE_LIMITS).catch(() => null),
  ]);

  const total = totals[0] ?? {};
  const ranked = Object.fromEntries(dimensions.map(([field]) => [field, [] as CostGroup[]])) as Record<CostDimension, CostGroup[]>;
  for (const row of groups) {
    ranked[row.field]?.push({ key: String(row.key), calls: num(row.calls), traces: num(row.traces), costUsd: num(row.costUsd), unknownCostSteps: num(row.unknownCostSteps), inputTokens: num(row.inputTokens), outputTokens: num(row.outputTokens), avgLatencyMs: num(row.avgLatencyMs) });
  }
  // A tool that only holds model calls has no cost of its own, so it is ranked by what it holds as well.
  const insideByTool = new Map((inside ?? []).map((row) => [String(row.key), row]));
  const held = (row: CostGroup) => row.costUsd + (row.insideUsd ?? 0);
  ranked.tool = ranked.tool.map((row) => {
    const found = insideByTool.get(row.key);
    return found ? { ...row, insideUsd: num(found.insideUsd), insideUnknownSteps: num(found.insideUnknownSteps) } : row;
  }).sort((a, b) => held(b) - held(a)).slice(0, RANKED_ROWS);
  return {
    range: { from: filters.fromMs, to: filters.toMs },
    totals: {
      costUsd: num(total.totalCost), inputTokens: num(total.totalInput), outputTokens: num(total.totalOutput), traces: num(total.traces), erroredTraces: num(total.erroredTraces), steps: num(total.steps),
      modelCalls: num(total.modelCalls), unknownCostSteps: num(total.unknownCostSteps),
      p50TraceCostUsd: num(perTrace[0]?.p50), p95TraceCostUsd: num(perTrace[0]?.p95), maxTraceCostUsd: num(perTrace[0]?.maxCost),
    },
    previous: { costUsd: num(previous[0]?.totalCost), unknownCostSteps: num(previous[0]?.unknownCostSteps), traces: num(previous[0]?.traces) },
    bucketSeconds,
    series: series.map((row) => ({ bucket: String(row.bucket), model: String(row.model), costUsd: num(row.costUsd) })),
    groups: ranked,
    /** False when the inside costs could not be read: a tool's $0 may then hold steps that did cost money. */
    insideKnown: inside !== null,
    metadata: meta ? { key: meta, rows: metaRows.map((row) => ({ key: String(row.key), calls: num(row.calls), traces: num(row.traces), costUsd: num(row.costUsd), unknownCostSteps: num(row.unknownCostSteps), inputTokens: num(row.inputTokens), outputTokens: num(row.outputTokens), avgLatencyMs: num(row.avgLatencyMs) })) } : null,
    topTraces: top.rows.map((row) => ({
      runId: row.runId, traceName: row.traceName, startedAt: row.startedAt, costUsd: num(row.totalCostUsd), unknownCostSteps: num(row.unknownCostSteps), inputTokens: num(row.inputTokens), outputTokens: num(row.outputTokens),
      durationMs: num(row.durationMs), modelId: row.modelId, errored: num(row.errorCount) > 0 && !num(row.recovered) && !num(row.running),
    })),
  };
}
export type CostBreakdown = Awaited<ReturnType<typeof costBreakdown>>;
