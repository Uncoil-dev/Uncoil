import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { BrokeBold } from "@/components/marketing/home/rounds/broke-bold";
import { BrokeDive } from "@/components/marketing/home/rounds/broke-dive";
import { BrokeEditorial } from "@/components/marketing/home/rounds/broke-editorial";

/** Hidden, not indexed: the step-that-broke section under the live hero. ?v=1..9 picks the take. */
export default async function BrokePreview({
  searchParams,
}: {
  searchParams: Promise<{ v?: string }>;
}) {
  const n = Number((await searchParams).v);
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      {n === 7 || n === 8 || n === 9 ? (
        <BrokeDive v={n} />
      ) : (
        <PaperGround>
          {n === 4 || n === 5 || n === 6 ? (
            <BrokeBold v={n} />
          ) : (
            <BrokeEditorial v={n === 2 || n === 3 ? n : 1} />
          )}
        </PaperGround>
      )}
    </div>
  );
}
