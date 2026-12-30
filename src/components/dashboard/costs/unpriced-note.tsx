import Link from "next/link";
import { compactNumber } from "../tracing/format";

/** Shown above totals that leave some cost out, with what to do about it. */
export function UnpricedNote({ projectId, unknownSteps }: { projectId: string; unknownSteps: number | undefined }) {
  if (!unknownSteps || unknownSteps <= 0) return null;
  return (
    <div role="note" className="border-b border-[#1F242C] bg-[#14110A] px-4 py-2 text-xs text-[#E8D88A]">
      {compactNumber(unknownSteps)} {unknownSteps === 1 ? "step has" : "steps have"} no known cost, so totals here count only the known part. Send the token counts of each model call,{" "}
      <Link href={`/dashboard/${encodeURIComponent(projectId)}/settings?tab=model-prices`} className="underline underline-offset-2 hover:text-white">add a price</Link> for new runs, or check the cost function in your code.
    </div>
  );
}
