import { PaperGround } from "@/components/marketing/home/paper";
import { BrokeIssue } from "@/components/marketing/home/rounds/broke-issue";
import { BrokeBento } from "@/components/marketing/home/rounds/broke-bento";
import { BrokeLayouts } from "@/components/marketing/home/rounds/broke-layouts";

/** Hidden, not indexed: the "where it broke" section on its own. ?v=1..5 picks a layout; none shows the homepage one. */
export default async function WherePreview({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return (
    <div className="overflow-x-clip bg-[#eceae3]">
      <PaperGround marks="broke" rich>{v === "bento" ? <BrokeBento /> : v ? <BrokeLayouts v={Number(v)} /> : <BrokeIssue />}</PaperGround>
    </div>
  );
}
