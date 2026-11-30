import Link from "next/link";
import { compactNumber } from "../tracing/format";

export function UnpricedNote({ projectId, unpricedCalls, modelCalls }: { projectId: string; unpricedCalls: number; modelCalls: number }) {
  if (unpricedCalls <= 0) return null;
  return (
    <div role="note" className="border-b border-[#1F242C] bg-[#14110A] px-4 py-2 text-xs text-[#E8D88A]">
      {compactNumber(unpricedCalls)} of {compactNumber(modelCalls)} model calls recorded tokens but no price, so they count as $0 here. The real total is higher.{" "}
      <Link href={`/dashboard/${encodeURIComponent(projectId)}/settings?tab=Model%20Definitions`} className="underline underline-offset-2 hover:text-white">Add a price</Link>
    </div>
  );
}
