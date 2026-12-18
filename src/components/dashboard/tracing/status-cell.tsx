import { runRecovered } from "./format";
import { failedStepsText, recoveredLabel } from "../recovered-badge";

/** The Status column: execution errors first, then a recorded failed check, then ok. The tooltip says whether any check scored the run. */
export function StatusCell({ row, failedCheck, passedChecks }: {
  row: { errorCount: number; recovered?: number | boolean | string }; failedCheck?: string; passedChecks?: string[];
}) {
  if (runRecovered(row)) return <span title={recoveredLabel(Number(row.errorCount))} className="rounded border border-[#FF8A8A]/60 px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">{failedStepsText(Number(row.errorCount))}</span>;
  if (Number(row.errorCount) > 0) return <span className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">{Number(row.errorCount)} error{Number(row.errorCount) === 1 ? "" : "s"}</span>;
  if (failedCheck) return <span title={`Run completed. Failed check: ${failedCheck}`} className="rounded bg-[#3A1C1F] px-2 py-0.5 font-mono text-xs text-[#FF8A8A]">check failed</span>;
  return <span title={passedChecks?.length ? `No execution errors. Passed: ${passedChecks.join(", ")}.` : "No execution errors. No quality check has scored this run yet."} className="rounded bg-[#15301F] px-2 py-0.5 font-mono text-xs text-[#5BE3A0]">ok</span>;
}
