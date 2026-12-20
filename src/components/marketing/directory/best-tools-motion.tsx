"use client";

import { useRef, type ReactNode } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { BODY, EASE, H2, LABEL, WRAP } from "@/components/marketing/home/ui";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { useCalm } from "@/components/marketing/home/use-calm";
import { chooseCriteria, trialSteps, type CriterionId } from "./best-tools-data";

// The moving parts of the best tools guide. Everything plays once when scrolled into view, then
// holds; with reduced motion it shows its end state straight away.

/** True once the block is mostly on screen, and stays true. Always true with reduced motion. */
function usePlay<T extends Element>(amount = 0.35) {
  const ref = useRef<T>(null);
  const seen = useInView(ref, { once: true, amount });
  const calm = useCalm();
  return { ref, play: seen || calm, calm };
}

/** Appears in place once `play` is on, after `delay` seconds. */
function In({ play, delay = 0, children, className = "" }: { play: boolean; delay?: number; children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 6 }} animate={play ? { opacity: 1, y: 0 } : undefined} transition={{ duration: 0.45, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

// 7x7 pixel icons, one per question; `#` is a filled square.
const ICONS: Record<CriterionId, readonly string[]> = {
  in: ["...#...", "..###..", ".#.#.#.", "...#...", "#######", "#.....#", "#######"],
  runs: ["#####..", ".......", ".###...", ".......", "..####.", ".......", "...####"],
  cost: [".#####.", "##...##", "#..#..#", "#.###.#", "#..#..#", "##...##", ".#####."],
  eval: ["...#...", "..###..", ".#####.", ".#####.", ".#####.", "#######", "...#..."],
  where: [".#####.", "#..#..#", "#######", "#..#..#", "#######", "#..#..#", ".#####."],
};

export function PixelIcon({ id, className = "" }: { id: CriterionId; className?: string }) {
  return (
    <svg viewBox="0 0 7 7" shapeRendering="crispEdges" aria-hidden="true" className={className}>
      {ICONS[id].flatMap((row, y) => [...row].map((c, x) => (c === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" /> : null)))}
    </svg>
  );
}

/** The picker under the title: one ruled cell per question, each jumping to its card below. */
export function QuestionPicker() {
  return (
    <nav aria-label="The five questions">
      <p className={`${LABEL} text-[#090909]/60`}>Start with what matters most to you</p>
      <ul className="mt-4 grid grid-cols-1 border-2 border-[#090909] bg-[#eceae3] shadow-[6px_6px_0_0_#090909] sm:grid-cols-2 lg:grid-cols-5">
        {chooseCriteria.map((c, i) => (
          <li key={c.id} className={`${i ? "border-t-2 border-[#090909] sm:border-t-0" : ""} ${i % 2 ? "sm:border-l-2" : ""} ${i > 1 ? "sm:border-t-2 lg:border-t-0" : ""} ${i === 2 || i === 4 ? "lg:border-l-2" : ""} border-[#090909] ${i === 4 ? "sm:col-span-2 lg:col-span-1" : ""}`}>
            <a
              href={`#q-${c.id}`}
              className="group flex h-full min-h-16 items-center gap-4 p-4 transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#090909] lg:min-h-32 lg:flex-col lg:items-start lg:justify-between"
            >
              <PixelIcon id={c.id} className="size-7 shrink-0" />
              <span className="flex w-full items-end justify-between gap-3">
                <span className="font-pixel text-[1.35rem] leading-[1] tracking-[-0.04em]">{c.short}</span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0 rotate-90 transition-transform duration-200 group-hover:translate-y-0.5" />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

const MONO = "font-mono text-[11px] leading-5";

/** What to look for, drawn small inside each card. */
function Look({ id, play }: { id: CriterionId; play: boolean }) {
  if (id === "in")
    return (
      <div className={`${MONO} w-full`}>
        <In play={play}><p className="break-all text-[#eceae3]/80">OTEL_EXPORTER_OTLP_ENDPOINT=https://&lt;backend&gt;</p></In>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {["tool A", "tool B", "tool C"].map((t, i) => (
            <In key={t} play={play} delay={0.5 + i * 0.25}>
              <span className="block border border-[#eceae3]/25 px-2 py-1.5 text-center text-[#eceae3]/70">{t}</span>
            </In>
          ))}
        </div>
        <In play={play} delay={1.3}><p className="mt-2 text-[#eceae3]/50">Same spans, any backend.</p></In>
      </div>
    );
  if (id === "runs") {
    const bars = [["agent run", 0, 100], ["model call", 0, 30], ["tool: search", 30, 35], ["tool: write", 65, 10], ["model call", 75, 25]] as const;
    return (
      <div className="grid w-full gap-1.5" role="img" aria-label="One run: a model call, two tool calls and a second model call, nested in order">
        {bars.map(([n, l, w], i) => (
          <div key={i} className="flex items-center gap-2">
            <span className={`${LABEL} w-24 shrink-0 text-[9px] text-[#eceae3]/55`}>{n}</span>
            <span className="relative h-2.5 flex-1 bg-[#eceae3]/10">
              <motion.span
                className={`absolute inset-y-0 origin-left ${i === 3 ? "bg-[#f4d44d]" : "bg-[#eceae3]/80"}`}
                style={{ left: `${l}%`, width: `${w}%` }}
                initial={{ scaleX: 0 }}
                animate={play ? { scaleX: 1 } : undefined}
                transition={{ duration: 0.5, delay: i * 0.3, ease: EASE }}
              />
            </span>
          </div>
        ))}
      </div>
    );
  }
  if (id === "cost")
    return (
      <div className={`${MONO} w-full`}>
        {[["run 4821", "$0.043"], ["run 4822", "$0.051"], ["run 4823", "$0.038"]].map(([r, c], i) => (
          <In key={r} play={play} delay={i * 0.3}>
            <p className="flex justify-between border-b border-[#eceae3]/12 py-1 text-[#eceae3]/80"><span>{r}</span><span className="font-bold text-[#eceae3]">{c}</span></p>
          </In>
        ))}
        <In play={play} delay={1.1}><p className="flex justify-between pt-1 text-[#eceae3]/45"><span>month total $412</span><span>no run to blame</span></p></In>
      </div>
    );
  if (id === "eval")
    return (
      <div className={`${MONO} flex w-full items-center gap-3`}>
        <div className="grid gap-1.5">
          {[0, 1, 2].map((i) => (
            <In key={i} play={play} delay={i * 0.3}>
              <span className="block border border-[#eceae3]/25 px-2 py-1 text-[#eceae3]/70">run failed</span>
            </In>
          ))}
        </div>
        <In play={play} delay={1} className="flex-1">
          <span className="block bg-[#f4d44d] px-3 py-2 text-[#090909] shadow-[4px_4px_0_0_#eceae3]">alert: failed 3 in a row</span>
        </In>
        <In play={play} delay={1.5}>
          <span className="block border border-[#eceae3]/40 px-2 py-2 text-[#eceae3]/80">add to eval set</span>
        </In>
      </div>
    );
  return (
    <div className={`${MONO} grid w-full gap-1.5`}>
      {["EU region?", "Self-hosting?", "How long is data kept?"].map((q, i) => (
        <In key={q} play={play} delay={i * 0.3}>
          <p className="flex items-center gap-3 text-[#eceae3]/80">
            <span aria-hidden="true" className="grid size-4 place-items-center border border-[#eceae3]/50">
              <motion.span className="size-2 bg-[#eceae3]" initial={{ scale: 0 }} animate={play ? { scale: 1 } : undefined} transition={{ duration: 0.25, delay: 0.4 + i * 0.3 }} />
            </span>
            {q}
          </p>
        </In>
      ))}
    </div>
  );
}

function QuestionCard({ c, className }: { c: (typeof chooseCriteria)[number]; className: string }) {
  const { ref, play } = usePlay<HTMLLIElement>(0.4);
  return (
    <li
      ref={ref}
      id={`q-${c.id}`}
      className={`relative flex scroll-mt-24 flex-col border border-[#eceae3]/15 bg-[#111110] p-5 outline outline-2 -outline-offset-2 outline-transparent transition-[outline-color] duration-500 target:outline-[#f4d44d] md:p-6 ${className}`}
    >
      <div className="flex min-h-[120px] flex-1 items-center" aria-hidden={c.id !== "runs"}>
        <Look id={c.id} play={play} />
      </div>
      <h3 className="mt-5 flex items-center gap-3 font-pixel text-[1.6rem] leading-[1] tracking-[-0.04em] text-[#eceae3] md:text-[1.85rem]">
        <PixelIcon id={c.id} className="size-5 shrink-0 text-[#f4d44d]" />
        {c.title}
      </h3>
      <p className="mt-2 max-w-[44ch] text-[15px] leading-6 text-[#eceae3]/65">{c.body}</p>
    </li>
  );
}

/** The five questions as a bento on the dark ground: each card draws what to look for, once. */
export function Questions() {
  return (
    <section aria-labelledby="bt-choose" className="relative isolate overflow-hidden bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20">
      <DarkField />
      <div className={`relative ${WRAP}`}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="bt-choose" className={H2}>Five questions that decide it.</h2>
          <p className={`max-w-[40ch] text-[#eceae3]/70 ${BODY}`}>Most tools record model calls. They differ on these five, so ask each one before you sign up.</p>
        </div>
        <ol className="mt-10 grid gap-3 md:mt-12 md:grid-cols-2 lg:grid-cols-6">
          {chooseCriteria.map((c, i) => (
            <QuestionCard key={c.id} c={c} className={i < 3 ? "lg:col-span-2" : `lg:col-span-3 ${i === 4 ? "md:col-span-2 lg:col-span-3" : ""}`} />
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Testing two tools as one dark diagram: four stages joined by arrows that light up once, in order. */
export function TestTwo() {
  const { ref, play, calm } = usePlay<HTMLOListElement>(0.4);
  return (
    <section aria-labelledby="bt-trial" className="relative isolate overflow-hidden bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20">
      <DarkField />
      <div className={`relative ${WRAP}`}>
        <h2 id="bt-trial" className={`${H2} max-w-[14ch]`}>Test two on your own traffic.</h2>
        <p className={`mt-6 max-w-[48ch] text-[#eceae3]/70 ${BODY}`}>A list can narrow it to two. Only your own runs can pick the one. It takes about a week.</p>

        <div className="mt-10 md:mt-14">
          <div aria-hidden="true" className="mb-3 hidden grid-cols-4 gap-10 font-mono text-[12px] uppercase tracking-[0.14em] md:grid">
            <span className="col-span-3 border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">Both tools, about a week</span>
            <span className="border-x-2 border-t-2 border-[#f4d44d] px-3 pt-2 text-[#f4d44d]">Then</span>
          </div>
          <ol ref={ref} className="grid gap-3 md:grid-cols-4 md:gap-10">
            {trialSteps.map(([t, b], i) => (
              <li key={t} className="relative">
                <motion.div
                  className="flex h-full flex-col border-2 p-5 md:min-h-48"
                  initial={calm ? false : { borderColor: "rgba(236,234,227,0.2)", opacity: 0.45 }}
                  animate={play ? { borderColor: i === trialSteps.length - 1 ? "#f4d44d" : "rgba(236,234,227,0.85)", opacity: 1 } : undefined}
                  transition={{ duration: 0.5, delay: 0.2 + i * 0.6, ease: EASE }}
                >
                  <span className={`${LABEL} text-[#eceae3]/50`}>Step {i + 1}</span>
                  <h3 className="mt-3 font-pixel text-[clamp(1.5rem,2vw,1.9rem)] leading-[0.95] tracking-[-0.05em]">{t}</h3>
                  <p className="mt-3 text-[15px] leading-6 text-[#eceae3]/70">{b}</p>
                </motion.div>
                {i < trialSteps.length - 1 && (
                  <motion.svg
                    aria-hidden="true"
                    viewBox="0 0 40 12"
                    className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 md:block"
                    initial={calm ? false : { opacity: 0 }}
                    animate={play ? { opacity: 1 } : undefined}
                    transition={{ duration: 0.3, delay: 0.5 + i * 0.6 }}
                  >
                    <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke="#eceae3" strokeOpacity="0.6" strokeWidth="1.5" />
                  </motion.svg>
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t-2 border-[#eceae3]/15 pt-6 sm:flex-row sm:flex-wrap sm:items-center sm:gap-8">
          <Link href="/tools/ai-observability-cost-calculator" className="inline-flex min-h-12 w-fit items-center gap-2 bg-[#f4d44d] px-6 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
            Run your numbers through the bill calculator <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <Link href="/docs/switching" className="inline-flex min-h-11 w-fit items-center gap-2 text-[15px] underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
            Read how to switch <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
