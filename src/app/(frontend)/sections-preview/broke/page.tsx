import type { ReactNode } from "react";
import { Hero } from "@/components/marketing/home/hero";
import { PaperGround } from "@/components/marketing/home/paper";
import { BrokeBold } from "@/components/marketing/home/rounds/broke-bold";
import { BrokeDive, BrokeQuiet } from "@/components/marketing/home/rounds/broke-dive";
import { BrokeFive } from "@/components/marketing/home/rounds/broke-five";
import { BrokeWild } from "@/components/marketing/home/rounds/broke-wild";
import { BrokeSimple } from "@/components/marketing/home/rounds/broke-simple";
import { BrokeEditorial } from "@/components/marketing/home/rounds/broke-editorial";

/** The same section at five levels of boldness, 1 the calmest. Each sits on its own ground. */
const LEVELS: Record<string, ReactNode> = {
  simple: (
    <PaperGround>
      <BrokeSimple />
    </PaperGround>
  ),
  "1": (
    <PaperGround>
      <BrokeQuiet />
    </PaperGround>
  ),
  "2": (
    <div className="bg-[#eceae3]">
      <BrokeBold v={6} />
    </div>
  ),
  "3": <BrokeDive v={8} />,
  "4": <BrokeDive v={7} />,
  "5": <BrokeDive v={9} />,
};

/**
 * Hidden, not indexed: the step-that-broke section under the live hero.
 * ?wild=1..5 picks a layout; ?take=1..5 picks a take on the chosen layout; ?level=1..5 a boldness level; ?v=1..9 shows the earlier takes.
 */
export default async function BrokePreview({ searchParams }: { searchParams: Promise<{ v?: string; level?: string; take?: string; wild?: string }> }) {
  const { v, level, take, wild } = await searchParams;
  const n = Number(v);
  let body: ReactNode;
  if (wild === "1")
    body = (
      <PaperGround>
        <BrokeWild v={1} />
      </PaperGround>
    );
  else if (wild) body = <BrokeWild v={Number(wild)} />;
  else if (take)
    body = (
      <PaperGround>
        <BrokeFive v={Number(take)} />
      </PaperGround>
    );
  else if (level && LEVELS[level]) body = LEVELS[level];
  else if (n === 7 || n === 8 || n === 9) body = <BrokeDive v={n} />;
  else
    body = (
      <PaperGround>
        {n === 4 || n === 5 || n === 6 ? <BrokeBold v={n} /> : <BrokeEditorial v={n === 2 || n === 3 ? n : 1} />}
      </PaperGround>
    );
  return (
    <div className="overflow-x-clip bg-[#090909]">
      <Hero />
      {body}
    </div>
  );
}
