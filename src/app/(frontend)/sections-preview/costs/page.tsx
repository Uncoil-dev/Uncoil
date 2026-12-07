import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { CostsExplore } from "@/components/marketing/home/rounds/costs-explore";
import { CostsFive } from "@/components/marketing/home/rounds/costs-five";
import { CostsSeam } from "@/components/marketing/home/rounds/costs-seam";
import { CostsSet } from "@/components/marketing/home/rounds/costs-set";
import { CostsNight } from "@/components/marketing/home/rounds/costs-night";
import { CostsTabs } from "@/components/marketing/home/rounds/costs-tabs";

/** Hidden, not indexed: the costs section under the live hero. ?x=1..5 picks an earlier take, ?v=1..5 an earlier layout. */
export default async function CostsPreview({ searchParams }: { searchParams: Promise<{ v?: string; x?: string }> }) {
  const { v, x } = await searchParams;
  const n = Number(x);
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      <PaperGround marks="costs">{v ? <CostsFive v={Number(v)} /> : n >= 2 ? <CostsExplore v={n} /> : x === "1" ? <CostsSeam /> : x === "set" ? <CostsSet /> : x === "tabs" ? <CostsTabs /> : <CostsNight />}</PaperGround>
    </div>
  );
}
