import { runRecovered, runRunning, runUnfinished } from "./format";
import { OLDER_CHECKS_NOT_READ } from "@/lib/run-verdict";
import { failedStepsText, recoveredLabel } from "../recovered-badge";

/**
 * The words the Status column uses. Execution outcome (completed, errors, failed steps in a run that finished) is separate from the quality
 * check outcome (check failed, check partial, checks passed). "completed" means the run ran to the end with no
 * execution errors and no check recorded; it never means the answer was checked.
 */
export const STATUS_LABELS = {
  completed: "completed",
  errors: (count: number) => `${count} error${count === 1 ? "" : "s"}`,
  failedSteps: failedStepsText,
  running: "running",
  unfinished: "not finished",
  checkFailed: "check failed",
  checkPartial: "check partial",
  checksPassed: "checks passed",
  loading: "loading",
} as const;

/** The Status column: a run still going with its failed steps so far, then execution errors, then a recorded failed check, then a recorded pass. A run with no recorded result reads "completed" (unchecked, never "passed") and a run whose results are still loading reads "loading". */
export function StatusCell({ row, failedCheck, passedChecks, checksLoaded = true, checksIncomplete = false }: {
  row: { errorCount: number; recovered?: number | boolean | string; running?: number | boolean | string; unfinished?: number | boolean | string }; failedCheck?: string; passedChecks?: string[]; checksLoaded?: boolean;
  /** The check read stopped at its limit, so a clean pass cannot be shown. */
  checksIncomplete?: boolean;
}) {
  const running = runRunning(row), errors = Number(row.errorCount);
  if (running && errors > 0) return <span title={`Still running. ${failedStepsText(errors)} so far.`} className="rounded bg-[#1B2027] px-2 py-0.5 font-mono text-xs text-[#C9CED6]">{STATUS_LABELS.running} · <span className="text-[#F4D44D]">{STATUS_LABELS.failedSteps(errors)}</span></span>;
  if (runRecovered(row)) return <span title={recoveredLabel(Number(row.errorCount))} className="rounded bg-[#2A2616] px-2 py-0.5 font-mono text-xs text-[#F4D44D]">{STATUS_LABELS.failedSteps(Number(row.errorCount))}</span>;
  if (Number(row.errorCount) > 0) return <span className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">{STATUS_LABELS.errors(Number(row.errorCount))}</span>;
  if (runUnfinished(row)) return <span title="This run went quiet with a step still open. Open it to see which one. The agent may have hung or been killed." className="rounded bg-[#2A2616] px-2 py-0.5 font-mono text-xs text-[#F4D44D]">{STATUS_LABELS.unfinished}</span>;
  if (failedCheck) return <span title={`Run completed. Failed check: ${failedCheck}${checksIncomplete ? `. ${OLDER_CHECKS_NOT_READ}.` : ""}`} className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">{STATUS_LABELS.checkFailed}</span>;
  if (checksIncomplete) {
    const newest = passedChecks?.length ? ` Newest passed: ${passedChecks.join(", ")}.` : "";
    const text = `No execution errors.${newest} ${OLDER_CHECKS_NOT_READ}.`;
    return <span title={text} aria-label={`${STATUS_LABELS.checkPartial}. ${text}`} className="rounded bg-[#2A2616] px-2 py-0.5 font-mono text-xs text-[#F4D44D]">{STATUS_LABELS.checkPartial}</span>;
  }
  if (running) return <span title="Still running. No execution errors so far." className="rounded bg-[#1B2027] px-2 py-0.5 font-mono text-xs text-[#C9CED6]">{STATUS_LABELS.running}</span>;
  if (passedChecks?.length) return <span title={`No execution errors. Passed: ${passedChecks.join(", ")}.`} className="rounded bg-[#15301F] px-2 py-0.5 font-mono text-xs text-[#5BE3A0]">{STATUS_LABELS.checksPassed}</span>;
  if (!checksLoaded) return <span title="Loading check results." className="rounded bg-[#1B2027] px-2 py-0.5 font-mono text-xs text-[#8B93A1]">{STATUS_LABELS.loading}</span>;
  return <span title="No execution errors. No pass or fail check has scored this run, so the answer is unchecked." className="rounded bg-[#1B2027] px-2 py-0.5 font-mono text-xs text-[#C9CED6]">{STATUS_LABELS.completed}</span>;
}
