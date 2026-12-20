import { runRecovered } from "./format";
import { OLDER_CHECKS_NOT_READ } from "@/lib/run-verdict";
import { failedStepsText, recoveredLabel } from "../recovered-badge";

/** The Status column: execution errors first, then a recorded failed check, then a recorded pass. A run with no recorded result reads "done" (not "ok") and a run whose results are still loading reads "…". */
export function StatusCell({ row, failedCheck, passedChecks, checksLoaded = true, checksIncomplete = false }: {
  row: { errorCount: number; recovered?: number | boolean | string }; failedCheck?: string; passedChecks?: string[]; checksLoaded?: boolean;
  /** The check read stopped at its limit, so a clean pass cannot be shown. */
  checksIncomplete?: boolean;
}) {
  if (runRecovered(row)) return <span title={recoveredLabel(Number(row.errorCount))} className="rounded border border-[#FF8A8A]/60 px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">{failedStepsText(Number(row.errorCount))}</span>;
  if (Number(row.errorCount) > 0) return <span className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">{Number(row.errorCount)} error{Number(row.errorCount) === 1 ? "" : "s"}</span>;
  if (failedCheck) return <span title={`Run completed. Failed check: ${failedCheck}${checksIncomplete ? `. ${OLDER_CHECKS_NOT_READ}.` : ""}`} className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">check failed</span>;
  if (checksIncomplete) {
    const newest = passedChecks?.length ? ` Newest passed: ${passedChecks.join(", ")}.` : "";
    const text = `No execution errors.${newest} ${OLDER_CHECKS_NOT_READ}.`;
    return <span title={text} aria-label={`Checks partial. ${text}`} className="rounded bg-[#2A2616] px-2 py-0.5 font-mono text-xs text-[#F4D44D]">partial</span>;
  }
  if (passedChecks?.length) return <span title={`No execution errors. Passed: ${passedChecks.join(", ")}.`} className="rounded bg-[#15301F] px-2 py-0.5 font-mono text-xs text-[#5BE3A0]">passed</span>;
  if (!checksLoaded) return <span title="Loading check results." className="rounded bg-[#1B2027] px-2 py-0.5 font-mono text-xs text-[#8B93A1]">…</span>;
  return <span title="No execution errors. No pass or fail check has scored this run, so the answer is unchecked." className="rounded bg-[#1B2027] px-2 py-0.5 font-mono text-xs text-[#C9CED6]">done</span>;
}
