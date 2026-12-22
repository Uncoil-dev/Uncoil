import { redactErrorText } from "@/lib/redaction";

export type RunSummarySource = {
  runId: string;
  traceName: string;
  startedAt: string;
  durationMs: number | string;
  spanCount: number | string;
  errorCount: number | string;
  totalCostUsd: number | string;
  inputTokens: number | string;
  outputTokens: number | string;
  firstErrorMessage?: string | null;
};

/** The public run summary shared by the runs list and the single-run endpoint; error text is redacted with the project's rules. */
export function toRunSummary(row: RunSummarySource, redactionRules?: string[]) {
  return {
    runId: row.runId,
    name: row.traceName,
    status: Number(row.errorCount) > 0 ? "failed" : "succeeded",
    startedAt: row.startedAt,
    durationMs: Number(row.durationMs),
    spanCount: Number(row.spanCount),
    totalCostUsd: Number(row.totalCostUsd),
    totalTokens: Number(row.inputTokens) + Number(row.outputTokens),
    firstError: row.firstErrorMessage ? redactErrorText(String(row.firstErrorMessage), redactionRules?.length ? redactionRules : undefined) : null,
  };
}
