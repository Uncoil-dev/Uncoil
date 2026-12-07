import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { Costs } from "@/components/marketing/home/rounds/costs";

/** Hidden, not indexed: the costs section under the live hero. */
export default function CostsPreview() {
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      <PaperGround marks="costs">
        <Costs />
      </PaperGround>
    </div>
  );
}
