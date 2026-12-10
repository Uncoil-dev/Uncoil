/** One row of the project home agents table: what an agent (a trace name) did over the window. */
export type AgentRow = { name: string; runs: number; failedRuns: number; costUsd: number; p50DurationMs: number; p99DurationMs: number };

export const AGENT_TABLE_DAYS = 7;
export const AGENT_TABLE_LIMIT = 8;

/** The last seven whole days up to now, so the table covers the same window on every load. */
export function agentTableRange(now = Date.now()) {
  return { fromMs: now - AGENT_TABLE_DAYS * 86_400_000, toMs: now };
}

/** Share of runs with an error, 0 to 1; 0 when there were no runs. */
export function errorRate(row: Pick<AgentRow, "runs" | "failedRuns">) {
  return row.runs > 0 ? row.failedRuns / row.runs : 0;
}

/** Nearest-rank percentile, so the demo matches how a plain sorted list reads. */
function percentile(sorted: number[], level: number) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * level))]! : 0;
}

/** Groups finished runs by trace name, busiest first. */
export function agentRows(runs: Array<{ traceName: string; errorCount: number; totalCostUsd: number; durationMs: number }>, limit = AGENT_TABLE_LIMIT): AgentRow[] {
  const groups = new Map<string, typeof runs>();
  for (const run of runs) {
    if (!run.traceName) continue;
    groups.set(run.traceName, [...(groups.get(run.traceName) ?? []), run]);
  }
  return [...groups.entries()]
    .map(([name, list]) => {
      const durations = list.map((run) => run.durationMs).sort((a, b) => a - b);
      return {
        name, runs: list.length, failedRuns: list.filter((run) => run.errorCount > 0).length,
        costUsd: list.reduce((sum, run) => sum + run.totalCostUsd, 0), p50DurationMs: percentile(durations, 0.5), p99DurationMs: percentile(durations, 0.99),
      };
    })
    .sort((a, b) => b.runs - a.runs || a.name.localeCompare(b.name))
    .slice(0, limit);
}
