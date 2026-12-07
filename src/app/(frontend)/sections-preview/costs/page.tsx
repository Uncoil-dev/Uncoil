import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { CostsSeam } from "@/components/marketing/home/rounds/costs-seam";
import { CostsFive } from "@/components/marketing/home/rounds/costs-five";

/** Hidden, not indexed: the costs section under the live hero. ?v=1..5 picks a layout. */
export default async function CostsPreview({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const { v } = await searchParams;
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      <PaperGround marks="costs">{v ? <CostsFive v={Number(v)} /> : <CostsSeam />}</PaperGround>
    </div>
  );
}
