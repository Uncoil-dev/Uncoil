import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { BrokeEditorial } from "@/components/marketing/home/rounds/broke-editorial";

/** Hidden, not indexed: the step-that-broke section under the live hero. ?v=1..3 picks the take. */
export default async function BrokePreview({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const n = Number((await searchParams).v);
  const v = n === 2 || n === 3 ? n : 1;
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      <PaperGround>
        <BrokeEditorial v={v} />
      </PaperGround>
    </div>
  );
}
