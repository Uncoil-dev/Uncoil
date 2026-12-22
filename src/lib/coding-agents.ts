import { sqlString, tinybirdRows } from "./tinybird";
import { UNKNOWN_COST_STEPS, uniqueSpans } from "./trace-list-sql";
import { models } from "./tools/models";
import { formatCostUsd as usd } from "./cost-breakdown";

/** Tags the Claude Code, Codex and OpenCode tracing plugins put on every step they send. */
export const CODING_AGENT_TAGS = ["claude-code", "codex", "opencode"] as const;
export const CODING_AGENT_DAYS = [7, 30, 90] as const;
/** A model call that sends more than this many input tokens is carrying a long conversation. */
export const BIG_CONTEXT_TOKENS = 100_000;
/** Opus calls that answer in fewer output tokens than this are small edits a cheaper model handles. */
export const SHORT_ANSWER_TOKENS = 1_000;

export type CodingAgentTotals = {
  costUsd: number; sessions: number; turns: number; people: number; modelCalls: number; inputTokens: number; outputTokens: number;
  cacheReadTokens: number; cacheWriteTokens: number; toolCalls: number; toolErrors: number; bigContextCalls: number; unknownCostSteps?: number;
};
export type CodingAgentRow = { key: string; costUsd: number; unknownCostSteps?: number; count: number; detail: string };
export type ModelRow = { key: string; costUsd: number; shortCostUsd: number; calls: number };
export type SavingsTip = { id: string; title: string; detail: string; savingUsd: number | null };
export type CodingAgentSummary = {
  days: number; totals: CodingAgentTotals; agents: CodingAgentRow[]; sessions: CodingAgentRow[]; repos: CodingAgentRow[];
  models: ModelRow[]; failingTools: CodingAgentRow[]; tips: SavingsTip[];
};

const num = (value: unknown) => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** List price per million output tokens for a model id, longest matching name first; null when unknown. */
function outputPrice(modelId: string) {
  const match = models.filter((model) => modelId.startsWith(model.id)).sort((a, b) => b.id.length - a.id.length)[0];
  return match ? match.output : null;
}

/** Rule-based tips from the period's own numbers. Each one names the number it comes from; none needs a model call. */
export function savingsTips(totals: CodingAgentTotals, rows: { models: ModelRow[]; sessions: CodingAgentRow[]; failingTools: CodingAgentRow[] }): SavingsTip[] {
  const tips: SavingsTip[] = [];
  const sonnet = outputPrice("claude-sonnet-5-5") ?? 0;
  const opus = rows.models.filter((row) => row.key.includes("opus") && row.shortCostUsd > 0);
  const opusSaving = opus.reduce((sum, row) => {
    const price = outputPrice(row.key);
    return price && sonnet && price > sonnet ? sum + row.shortCostUsd * (1 - sonnet / price) : sum;
  }, 0);
  if (opusSaving >= 1) {
    const short = opus.reduce((sum, row) => sum + row.shortCostUsd, 0);
    tips.push({ id: "model", title: "Use Sonnet for small edits", savingUsd: opusSaving,
      detail: `${usd(short)} went to Opus calls that answered in under ${SHORT_ANSWER_TOKENS.toLocaleString("en-US")} tokens. At list prices Sonnet would have cost about ${usd(opusSaving)} less.` });
  }
  const big = pct(totals.bigContextCalls, totals.modelCalls);
  if (totals.modelCalls >= 20 && big >= 25) {
    tips.push({ id: "compact", title: "Compact long sessions", savingUsd: null,
      detail: `${big}% of model calls sent over ${BIG_CONTEXT_TOKENS / 1000}k tokens of conversation. Run /compact, or start a new session for a new task.` });
  }
  const cached = pct(totals.cacheReadTokens, totals.inputTokens);
  if (totals.inputTokens >= 1_000_000 && totals.cacheReadTokens + totals.cacheWriteTokens > 0 && cached < 50) {
    tips.push({ id: "cache", title: "Keep the cache warm", savingUsd: null,
      detail: `Only ${cached}% of input tokens were cheap cache reads. The cache expires after a few idle minutes, so long pauses mid-session send the whole conversation at full price again.` });
  }
  const top = rows.sessions[0];
  // A share of the period means nothing while part of the period's cost is missing.
  if (top && !totals.unknownCostSteps && totals.sessions >= 5 && pct(top.costUsd, totals.costUsd) >= 30) {
    tips.push({ id: "session", title: "One session spent the most", savingUsd: null,
      detail: `One session cost ${usd(top.costUsd)}, ${pct(top.costUsd, totals.costUsd)}% of the period. Open it to see which turns ran long.` });
  }
  const tool = rows.failingTools[0];
  if (tool && tool.count >= 5) {
    tips.push({ id: "tool", title: `Fix failing ${tool.key} calls`, savingUsd: null,
      detail: `${tool.key} failed ${tool.count} times. Every failure costs the agent another turn to recover.` });
  }
  return tips;
}

/** Everything the coding-agent home shows for the last `days` days, from stored steps only. */
export async function codingAgentSummary(projectId: string, days: number): Promise<CodingAgentSummary> {
  const span = CODING_AGENT_DAYS.find((value) => value === days) ?? 30;
  const tags = CODING_AGENT_TAGS.map((tag) => `'${tag}'`).join(",");
  const scope = `projectId = '${sqlString(projectId)}' AND createdAt >= now() - INTERVAL ${span} DAY AND hasAny(tags, [${tags}])`;
  const repo = "arrayFirst(t -> startsWith(t, 'repo:'), tags)";
  const cache = (key: string) => `sum(JSONExtractUInt(metadata, '${key}'))`;
  // Claude Code counts cache tokens inside inputTokens; some OpenTelemetry sources count them apart, so add them back there.
  const cached = "JSONExtractUInt(metadata, 'cacheReadTokens') + JSONExtractUInt(metadata, 'cacheWriteTokens')";
  const input = `if(${cached} > inputTokens, inputTokens + ${cached}, inputTokens)`;
  type Raw = Record<string, unknown>;
  const [totalsRows, agentRows, sessionRows, repoRows, modelRows, toolRows] = await Promise.all([
    tinybirdRows<Raw>(`SELECT sum(costUsd) AS t_costUsd, ${UNKNOWN_COST_STEPS.replace("unknownCostSteps", "t_unknownCostSteps")}, uniqExactIf(sessionId, sessionId != '') AS t_sessions, uniqExact(runId) AS t_turns, uniqExactIf(endUserId, endUserId != '') AS t_people,
      countIf(modelId != '') AS t_modelCalls, sum(${input}) AS t_inputTokens, sum(outputTokens) AS t_outputTokens, ${cache("cacheReadTokens")} AS t_cacheReadTokens, ${cache("cacheWriteTokens")} AS t_cacheWriteTokens,
      countIf(spanType = 'tool_call') AS t_toolCalls, countIf(spanType = 'tool_call' AND errorType != '') AS t_toolErrors, countIf(modelId != '' AND ${input} > ${BIG_CONTEXT_TOKENS}) AS t_bigContextCalls
      FROM ${uniqueSpans(scope)}`),
    tinybirdRows<Raw>(`SELECT arrayFirst(t -> has([${tags}], t), tags) AS key, sum(costUsd) AS costUsd, ${UNKNOWN_COST_STEPS}, uniqExactIf(sessionId, sessionId != '') AS n, '' AS detail FROM ${uniqueSpans(scope)} GROUP BY key ORDER BY costUsd DESC`),
    tinybirdRows<Raw>(`SELECT sessionId AS key, sum(costUsd) AS costUsd, ${UNKNOWN_COST_STEPS}, uniqExact(runId) AS n, anyIf(${repo}, ${repo} != '') AS detail FROM ${uniqueSpans(`${scope} AND sessionId != ''`)} GROUP BY key ORDER BY costUsd DESC LIMIT 8`),
    tinybirdRows<Raw>(`SELECT ${repo} AS key, sum(costUsd) AS costUsd, ${UNKNOWN_COST_STEPS}, uniqExactIf(sessionId, sessionId != '') AS n, '' AS detail FROM ${uniqueSpans(scope)} WHERE key != '' GROUP BY key ORDER BY costUsd DESC LIMIT 8`),
    tinybirdRows<Raw>(`SELECT modelId AS key, sumIf(costUsd, outputTokens < ${SHORT_ANSWER_TOKENS}) AS shortCost, sum(costUsd) AS cost, count() AS calls FROM ${uniqueSpans(`${scope} AND modelId != ''`)} GROUP BY key ORDER BY cost DESC LIMIT 10`),
    tinybirdRows<Raw>(`SELECT toolName AS key, 0 AS costUsd, countIf(errorType != '') AS n, toString(count()) AS detail FROM ${uniqueSpans(`${scope} AND spanType = 'tool_call'`)} GROUP BY key HAVING n > 0 ORDER BY n DESC LIMIT 5`),
  ]);
  const raw = totalsRows[0] ?? {};
  const totals = Object.fromEntries(["costUsd", "sessions", "turns", "people", "modelCalls", "inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "toolCalls", "toolErrors", "bigContextCalls", "unknownCostSteps"]
    .map((key) => [key, num(raw[`t_${key}`])])) as CodingAgentTotals;
  const row = (item: Raw): CodingAgentRow => ({ key: String(item.key ?? ""), costUsd: num(item.costUsd), unknownCostSteps: num(item.unknownCostSteps), count: num(item.n), detail: String(item.detail ?? "") });
  const sessions = sessionRows.map(row);
  const failingTools = toolRows.map(row);
  const modelList = modelRows.map((item) => ({ key: String(item.key), costUsd: num(item.cost), shortCostUsd: num(item.shortCost), calls: num(item.calls) }));
  return {
    days: span, totals, agents: agentRows.map(row).filter((item) => item.key), sessions, repos: repoRows.map(row), models: modelList, failingTools,
    tips: savingsTips(totals, { models: modelList, sessions, failingTools }),
  };
}
