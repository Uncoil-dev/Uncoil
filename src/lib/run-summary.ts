import { redactString } from "@/lib/redaction";

export type RunSummarySource = {
  runId: string;
  traceName: string;
  startedAt: string;
  durationMs: number | string;
  spanCount: number | string;
  errorCount: number | string;
  recovered?: number | boolean;
  running?: number | boolean;
  totalCostUsd: number | string;
  inputTokens: number | string;
  outputTokens: number | string;
  firstErrorMessage?: string | null;
};

export type RunOutcome = "running" | "failed" | "recovered" | "succeeded";

/** How the run stands. A failed step makes a run failed only when the run did not get past it. */
function runOutcome(row: RunSummarySource): RunOutcome {
  if (Number(row.running)) return "running";
  if (Number(row.errorCount) === 0) return "succeeded";
  return Number(row.recovered) ? "recovered" : "failed";
}

/** The public run summary shared by the runs list and the single-run endpoint; error text is redacted with the project's rules. */
export function toRunSummary(row: RunSummarySource, redactionRules?: string[]) {
  return {
    runId: row.runId,
    name: row.traceName,
    // The published meaning: failed when any step failed. `outcome` says how the run ended.
    status: Number(row.errorCount) > 0 ? "failed" : "succeeded",
    outcome: runOutcome(row),
    startedAt: row.startedAt,
    durationMs: Number(row.durationMs),
    spanCount: Number(row.spanCount),
    totalCostUsd: Number(row.totalCostUsd),
    totalTokens: Number(row.inputTokens) + Number(row.outputTokens),
    firstError: row.firstErrorMessage ? redactString(String(row.firstErrorMessage), redactionRules?.length ? redactionRules : undefined) : null,
  };
}
