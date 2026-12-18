import { sqlString, tinybirdRows } from "@/lib/tinybird";
import { uniqueSpans } from "@/lib/trace-list-sql";
import { explainChange, type ModelWindow, type ReleaseWindow, type ToolWindow, type WindowStats } from "@/lib/cost-change";

const num = (value: unknown) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
const LOOP_REPEATS = 5;

/** Reads the aggregates of one window for a project. Run time is the root span's recorded latency. */
export async function windowStats(projectId: string, fromMs: number, toMs: number): Promise<WindowStats> {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND createdAt < toDateTime(${Math.floor(toMs / 1000)}) AND (NOT isStreamChunk OR streamFinal)`;
  const calls = `${scope} AND modelId != ''`;
  const [runs, models, tools, retries, loops, releases] = await Promise.all([
    tinybirdRows<Record<string, unknown>>(`SELECT count() AS runs, sum(runCost) AS costUsd, quantile(0.5)(latency) AS p50, quantileIf(0.95)(latency, failed = 0) AS successP95 FROM (
      SELECT runId, sum(costUsd) AS runCost, maxIf(latencyMs, parentSpanId = '') AS latency, max(errorType != '') AS failed FROM ${uniqueSpans(scope)} GROUP BY runId)`),
    tinybirdRows<Record<string, unknown>>(`SELECT modelId AS model, count() AS calls, sum(costUsd) AS costUsd, sum(inputTokens) AS inputTokens, sum(outputTokens) AS outputTokens, avg(latencyMs) AS avgLatencyMs
      FROM ${uniqueSpans(calls)} GROUP BY modelId ORDER BY costUsd DESC LIMIT 20`),
    tinybirdRows<Record<string, unknown>>(`SELECT toolName AS tool, count() AS calls FROM ${uniqueSpans(`${scope} AND toolName != ''`)} GROUP BY toolName ORDER BY calls DESC LIMIT 30`),
    tinybirdRows<Record<string, unknown>>(`SELECT countIf(retryCount > 0) AS calls, sumIf(costUsd, retryCount > 0) AS costUsd FROM ${uniqueSpans(calls)}`),
    tinybirdRows<Record<string, unknown>>(`SELECT uniqExact(runId) AS runs FROM (
      SELECT runId, toolName, count() AS n FROM ${uniqueSpans(`${scope} AND toolName != '' AND input != ''`)} GROUP BY runId, toolName, cityHash64(input) HAVING n >= ${LOOP_REPEATS})`),
    tinybirdRows<Record<string, unknown>>(`SELECT release, count() AS runs, sum(runCost) AS costUsd, avg(latency) AS avgRunLatencyMs FROM (
      SELECT runId, any(release) AS release, sum(costUsd) AS runCost, maxIf(latencyMs, parentSpanId = '') AS latency FROM ${uniqueSpans(`${scope} AND release != ''`)} GROUP BY runId) GROUP BY release ORDER BY runs DESC LIMIT 10`),
  ]);
  const head = runs[0] ?? {};
  return {
    runs: num(head.runs), costUsd: num(head.costUsd), runLatencyP50Ms: num(head.p50), successRunLatencyP95Ms: num(head.successP95),
    models: models.map((r): ModelWindow => ({ model: String(r.model), calls: num(r.calls), costUsd: num(r.costUsd), inputTokens: num(r.inputTokens), outputTokens: num(r.outputTokens), avgLatencyMs: num(r.avgLatencyMs) })),
    tools: tools.map((r): ToolWindow => ({ tool: String(r.tool), calls: num(r.calls) })),
    retriedCalls: num(retries[0]?.calls), retriedCostUsd: num(retries[0]?.costUsd), loopRuns: num(loops[0]?.runs),
    releases: releases.map((r): ReleaseWindow => ({ release: String(r.release), runs: num(r.runs), costUsd: num(r.costUsd), avgRunLatencyMs: num(r.avgRunLatencyMs) })),
  };
}

/** Compares the window ending at `toMs` with the equally long window before it. */
export async function explainProjectChange(projectId: string, fromMs: number, toMs: number) {
  const span = toMs - fromMs;
  const [before, after] = await Promise.all([windowStats(projectId, fromMs - span, fromMs), windowStats(projectId, fromMs, toMs)]);
  return explainChange(before, after);
}
