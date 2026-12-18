import { sqlString, tinybirdRows } from "@/lib/tinybird";
import { uniqueSpans } from "@/lib/trace-list-sql";
import { BIG_PROMPT_TOKENS, RUNAWAY_RETRIES, SMALL_CALL, rankCostFixes, type CostDoctorInput, type ModelUsage, type WasteUsage } from "@/lib/cost-doctor";

const num = (value: unknown) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };

/** Reads one window of model calls for a project and ranks the fixes. Stored token counts and costs only. */
export async function costDoctor(projectId: string, fromMs: number, toMs: number) {
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= toDateTime(${Math.floor(fromMs / 1000)}) AND createdAt < toDateTime(${Math.floor(toMs / 1000)}) AND modelId != '' AND (NOT isStreamChunk OR streamFinal)`;
  const small = `inputTokens <= ${SMALL_CALL.inputTokens} AND outputTokens <= ${SMALL_CALL.outputTokens}`;
  const big = `inputTokens >= ${BIG_PROMPT_TOKENS}`;
  const [usage, duplicates, retries] = await Promise.all([
    tinybirdRows<Record<string, unknown>>(`SELECT modelId AS model, count() AS calls, sum(costUsd) AS modelCostUsd,
      countIf(${small}) AS smallCalls, sumIf(inputTokens, ${small}) AS smallInputTokens, sumIf(outputTokens, ${small}) AS smallOutputTokens, sumIf(costUsd, ${small}) AS smallCostUsd,
      countIf(${big}) AS bigPromptCalls, sumIf(inputTokens, ${big}) AS bigPromptInputTokens
      FROM ${uniqueSpans(scope)} GROUP BY modelId ORDER BY modelCostUsd DESC LIMIT 20`),
    tinybirdRows<Record<string, unknown>>(`SELECT model, sum(n - 1) AS calls, sum(cost * (n - 1) / n) AS wastedUsd, uniqExact(runId) AS runs FROM (
      SELECT runId, modelId AS model, count() AS n, sum(costUsd) AS cost FROM ${uniqueSpans(`${scope} AND input != '' AND costUsd > 0`)} GROUP BY runId, model, cityHash64(input) HAVING n > 1)
      GROUP BY model ORDER BY wastedUsd DESC LIMIT 20`),
    tinybirdRows<Record<string, unknown>>(`SELECT model, sum(retried) AS calls, sum(cost) AS wastedUsd, uniqExact(runId) AS runs FROM (
      SELECT runId, modelId AS model, countIf(retryCount > 0) AS retried, sumIf(costUsd, retryCount > 0) AS cost FROM ${uniqueSpans(scope)} GROUP BY runId, model HAVING retried >= ${RUNAWAY_RETRIES})
      GROUP BY model ORDER BY wastedUsd DESC LIMIT 20`),
  ]);
  const input: CostDoctorInput = {
    models: usage.map((row): ModelUsage => ({
      model: String(row.model), calls: num(row.calls), costUsd: num(row.modelCostUsd), smallCalls: num(row.smallCalls), smallInputTokens: num(row.smallInputTokens),
      smallOutputTokens: num(row.smallOutputTokens), smallCostUsd: num(row.smallCostUsd), bigPromptCalls: num(row.bigPromptCalls), bigPromptInputTokens: num(row.bigPromptInputTokens),
    })),
    duplicates: duplicates.map((row): WasteUsage => ({ model: String(row.model), calls: num(row.calls), wastedUsd: num(row.wastedUsd), runs: num(row.runs) })),
    retries: retries.map((row): WasteUsage => ({ model: String(row.model), calls: num(row.calls), wastedUsd: num(row.wastedUsd), runs: num(row.runs) })),
  };
  return { range: { from: fromMs, to: toMs }, spendUsd: input.models.reduce((sum, row) => sum + row.costUsd, 0), fixes: rankCostFixes(input) };
}
export type CostDoctorResult = Awaited<ReturnType<typeof costDoctor>>;
