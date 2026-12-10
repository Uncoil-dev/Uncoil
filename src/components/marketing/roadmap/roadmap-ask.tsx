import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { IDEAS_BOARD_URL } from "@/lib/community";
import { H2, LABEL, primary, secondary } from "@/components/marketing/home/ui";

const STEPS = [
  ["Post", "Say what is blocking your agents."],
  ["Vote", "Back an idea that matches yours."],
  ["Moves up", "Ideas with real failures behind them go first."],
] as const;

/**
 * Can I ask for something? The way a request gets onto the list, as three steps that climb like
 * stairs toward the ideas board, with the heading and actions beside them.
 */
export function RoadmapAsk() {
  return (
    <section className="px-5 pb-20 pt-14 md:px-10 md:pb-28 md:pt-20" aria-labelledby="ask-title">
      <div className="mx-auto grid w-full max-w-[1280px] gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-end lg:gap-16">
        <div>
          <h2 id="ask-title" className={H2}>
            Missing something<span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">?</span>
          </h2>
          <p className="mt-6 max-w-[36ch] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">
            Post it on the public ideas board, or vote on one that matches. Anyone can read it and follow along.
          </p>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center">
            <a href={IDEAS_BOARD_URL} className={`w-full sm:w-auto ${primary("cream")}`}>
              <span>Request a feature</span>
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </a>
            <Link href="/changelog" className={`w-full sm:w-auto ${secondary("cream")}`}>
              See what shipped
            </Link>
          </div>
        </div>
        {/* Each step sits a stair higher than the one before; on phones they stack. */}
        <ol className="grid gap-3 md:grid-cols-3 md:items-end md:gap-0">
          {STEPS.map(([t, body], i) => (
            <li
              key={t}
              className={`flex flex-col justify-between border-2 border-[#090909] p-5 md:[&:not(:first-child)]:-ml-0.5 ${i === 2 ? "bg-[#090909] text-[#eceae3] md:min-h-[300px]" : i === 1 ? "bg-[#eceae3] md:min-h-[230px]" : "bg-[#eceae3] md:min-h-[160px]"}`}
            >
              <span className={`${LABEL} ${i === 2 ? "text-[#f4d44d]" : "text-[#090909]/55"}`}>Step {i + 1}</span>
              <span className="mt-6 block">
                <span className="block font-pixel text-[clamp(1.8rem,2.6vw,2.5rem)] leading-none tracking-[-0.05em]">{t}</span>
                <span className={`mt-2 block text-[15px] leading-6 ${i === 2 ? "text-[#eceae3]/75" : "text-[#090909]/70"}`}>{body}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
