import { sqlString, STEP_TYPE, tinybirdRows } from "@/lib/tinybird";
import { uniqueSpans } from "@/lib/trace-list-sql";
import { contextGrowth, explainChange, type ModelWindow, type ReleaseWindow, type ToolWindow, type TurnRow, type WindowStats } from "@/lib/cost-change";

const num = (value: unknown) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
const LOOP_REPEATS = 5;
const toCohort = (r: Record<string, unknown>): ReleaseWindow => ({ release: String(r.cohort), runs: num(r.runs), costUsd: num(r.costUsd), avgRunLatencyMs: num(r.avgRunLatencyMs), firstSeenMs: num(r.firstSeen) * 1000, lastSeenMs: num(r.lastSeen) * 1000 });

/** Runs, cost and time span per release or prompt version (any SQL expression for the label). */
const cohorts = (scope: string, expr: string) => tinybirdRows<Record<string, unknown>>(`SELECT cohort, count() AS runs, sum(runCost) AS costUsd, avg(latency) AS avgRunLatencyMs, toUnixTimestamp(min(first)) AS firstSeen, toUnixTimestamp(max(last)) AS lastSeen FROM (
  SELECT runId, any(${expr}) AS cohort, sum(costUsd) AS runCost, maxIf(latencyMs, parentSpanId = '') AS latency, min(createdAt) AS first, max(createdAt) AS last FROM ${uniqueSpans(`${scope} AND ${expr} != ''`)} GROUP BY runId) GROUP BY cohort ORDER BY runs DESC LIMIT 10`);

/** Reads the aggregates of one window for a project. Run time is the root span's recorded latency. */
export async function windowStats(projectId: string, fromMs: number, toMs: number): Promise<WindowStats> {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND createdAt < toDateTime(${Math.floor(toMs / 1000)}) AND (NOT isStreamChunk OR streamFinal)`;
  const calls = `${scope} AND modelId != ''`;
  const [runs, models, tools, retries, loops, releases, promptVersions] = await Promise.all([
    tinybirdRows<Record<string, unknown>>(`SELECT count() AS runs, sum(runCost) AS costUsd, quantile(0.5)(latency) AS p50, quantileIf(0.95)(latency, failed = 0) AS successP95 FROM (
      SELECT runId, sum(costUsd) AS runCost, maxIf(latencyMs, parentSpanId = '') AS latency, max(errorType != '') AS failed FROM ${uniqueSpans(scope)} GROUP BY runId)`),
    tinybirdRows<Record<string, unknown>>(`SELECT modelId AS model, count() AS calls, sum(costUsd) AS costUsd, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens, avg(latencyMs) AS avgLatencyMs
      FROM ${uniqueSpans(calls)} GROUP BY modelId ORDER BY costUsd DESC LIMIT 20`),
    tinybirdRows<Record<string, unknown>>(`SELECT toolName AS tool, count() AS calls, quantile(0.95)(latencyMs) AS p95 FROM ${uniqueSpans(`${scope} AND ${STEP_TYPE} = 'tool' AND toolName != ''`)} GROUP BY toolName ORDER BY calls DESC LIMIT 30`),
    tinybirdRows<Record<string, unknown>>(`SELECT countIf(retryCount > 0) AS calls, sumIf(costUsd, retryCount > 0) AS costUsd FROM ${uniqueSpans(calls)}`),
    tinybirdRows<Record<string, unknown>>(`SELECT uniqExact(runId) AS runs FROM (
      SELECT runId, toolName, count() AS n FROM ${uniqueSpans(`${scope} AND ${STEP_TYPE} = 'tool' AND toolName != '' AND input != ''`)} GROUP BY runId, toolName, cityHash64(input) HAVING n >= ${LOOP_REPEATS})`),
    cohorts(scope, "release"),
    cohorts(scope, "JSONExtractString(metadata, 'promptVersion')"),
  ]);
  const head = runs[0] ?? {};
  return {
    runs: num(head.runs), costUsd: num(head.costUsd), runLatencyP50Ms: num(head.p50), successRunLatencyP95Ms: num(head.successP95),
    models: models.map((r): ModelWindow => ({ model: String(r.model), calls: num(r.calls), costUsd: num(r.costUsd), inputTokens: num(r.inputTokens), outputTokens: num(r.outputTokens), avgLatencyMs: num(r.avgLatencyMs) })),
    tools: tools.map((r): ToolWindow => ({ tool: String(r.tool), calls: num(r.calls), p95LatencyMs: num(r.p95) })),
    retriedCalls: num(retries[0]?.calls), retriedCostUsd: num(retries[0]?.costUsd), loopRuns: num(loops[0]?.runs),
    releases: releases.map(toCohort),
    promptVersions: promptVersions.map(toCohort),
  };
}

/** Compares the window ending at `toMs` with the equally long window before it. */
export async function explainProjectChange(projectId: string, fromMs: number, toMs: number) {
  const span = toMs - fromMs;
  const [before, after] = await Promise.all([windowStats(projectId, fromMs - span, fromMs), windowStats(projectId, fromMs, toMs)]);
  return explainChange(before, after);
}

/** Input tokens per call by session turn (from the `turn` metadata field), for contextGrowth. */
export async function turnRows(projectId: string, fromMs: number, toMs: number): Promise<TurnRow[]> {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND createdAt < toDateTime(${Math.floor(toMs / 1000)}) AND modelId != '' AND JSONHas(metadata, 'turn') AND (NOT isStreamChunk OR streamFinal)`;
  const rows = await tinybirdRows<Record<string, unknown>>(`SELECT JSONExtractInt(metadata, 'turn') AS turn, count() AS calls, avg(inputTokens) AS avgInputTokens FROM ${uniqueSpans(scope)} GROUP BY turn ORDER BY turn LIMIT 200`);
  return rows.map((r) => ({ turn: num(r.turn), calls: num(r.calls), avgInputTokens: num(r.avgInputTokens) }));
}
export async function explainContextGrowth(projectId: string, fromMs: number, toMs: number) {
  return contextGrowth(await turnRows(projectId, fromMs, toMs));
}
