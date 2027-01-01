"use client";

import { useRef, type ReactNode } from "react";
import { LayoutGroup, motion, useInView } from "framer-motion";
import { EASE, H2, LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { roadmapRules, roadmapStages } from "@/components/marketing/company/roadmap-data";

/** True once the card is in view, or straight away with reduced motion. Each card plays once, then holds. */
function usePlay() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.6 });
  const calm = useCalm();
  return { ref, play: seen || calm, calm };
}

function Card({ n, children, className = "" }: { n: number; children: (p: { play: boolean; calm: boolean }) => ReactNode; className?: string }) {
  const { ref, play, calm } = usePlay();
  const [title, body] = roadmapRules[n];
  return (
    <article ref={ref} className={`flex flex-col border-2 border-[#090909] bg-[#eceae3] p-5 shadow-[6px_6px_0_0_#090909] md:p-6 ${className}`}>
      <div className="flex min-h-[184px] flex-1 items-center" aria-hidden="true">
        {children({ play, calm })}
      </div>
      <h3 className="mt-6 font-pixel text-[clamp(1.7rem,2.4vw,2.25rem)] leading-[0.95] tracking-[-0.05em]">{title}</h3>
      <p className="mt-2 max-w-[44ch] text-[15px] leading-6 text-[#090909]/75">{body}</p>
    </article>
  );
}

const FAILURE = "What would have caught a failure in production";

/** Rule one: the planned queue, and the item that would have caught a real failure moving to the top. */
function Queue({ play, calm }: { play: boolean; calm: boolean }) {
  const queue = roadmapStages[2].items;
  const rows = play ? [FAILURE, ...queue] : [...queue, FAILURE];
  return (
    <LayoutGroup>
      <ol className="grid w-full gap-1.5">
        {rows.map((r, i) => (
          <motion.li
            key={r}
            layout={!calm}
            transition={{ duration: 0.8, ease: EASE, delay: 0.3 }}
            className={`flex items-center gap-3 border-2 border-[#090909] px-3 py-2 text-[13px] leading-5 ${r === FAILURE ? "bg-[#f4d44d] font-medium" : "bg-[#eceae3]"}`}
          >
            <span className="w-4 font-mono text-[11px]">{i + 1}</span>
            {r}
          </motion.li>
        ))}
      </ol>
    </LayoutGroup>
  );
}

/** Rule two: dates fill in only for work in progress; planned work keeps its date blank. */
function Dates({ play }: { play: boolean }) {
  const rows = [
    ...roadmapStages[1].items.slice(0, 2).map((name) => ({ name, when: "Being built" })),
    ...roadmapStages[2].items.slice(0, 2).map((name) => ({ name, when: "No date yet" })),
  ];
  return (
    <ul className="grid w-full grid-cols-[minmax(0,1fr)] gap-0 border-t-2 border-[#090909]">
      {rows.map((r, i) => (
        <li key={r.name} className="flex items-center justify-between gap-4 border-b border-[#090909]/20 py-2.5 text-[13px] leading-5">
          <span className="truncate">{r.name}</span>
          <motion.span
            initial={{ opacity: 0 }}
            animate={play ? { opacity: 1 } : undefined}
            transition={{ duration: 0.4, delay: 0.2 + i * 0.3, ease: EASE }}
            className={`shrink-0 px-2 py-0.5 ${LABEL} ${r.when === "Being built" ? "bg-[#090909] text-[#eceae3]" : "border border-dashed border-[#090909]/40 text-[#090909]/55"}`}
          >
            {r.when}
          </motion.span>
        </li>
      ))}
    </ul>
  );
}

/** Rule three: a new control arrives as something you can see first, and acting on it is a switch you turn on. */
function Optin({ play }: { play: boolean }) {
  const steps = [
    { label: "Ships as", value: "Shown on your runs" },
    { label: "Then", value: "Off until you turn it on" },
  ];
  return (
    <div className="grid w-full gap-3">
      {steps.map((s, i) => (
        <motion.div
          key={s.label}
          initial={{ opacity: 0, x: -12 }}
          animate={play ? { opacity: 1, x: 0 } : undefined}
          transition={{ duration: 0.5, delay: 0.2 + i * 0.5, ease: EASE }}
          className="flex items-center justify-between gap-4 border-2 border-[#090909] px-4 py-3"
        >
          <span>
            <span className={`block text-[#090909]/55 ${LABEL}`}>{s.label}</span>
            <span className="mt-1 block text-[14px] leading-5">{s.value}</span>
          </span>
          {i === 0 ? (
            <span className="grid size-8 shrink-0 place-items-center border-2 border-[#090909]">
              <span className="size-2.5 bg-[#090909]" />
            </span>
          ) : (
            <span className="flex h-7 w-12 shrink-0 items-center border-2 border-[#090909] p-0.5">
              <span className="size-5 bg-[#090909]/30" />
            </span>
          )}
        </motion.div>
      ))}
    </div>
  );
}

/**
 * How do things move up the list? The three rules as cards on the paper, each with a small piece
 * that acts the rule out. Each plays once when it comes into view, then holds.
 */
export function RoadmapRules() {
  return (
    <section className="px-5 pb-16 pt-24 md:px-10 md:pb-24 md:pt-32" aria-labelledby="rules-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="rules-title" className={H2}>Three rules decide what moves up.</h2>
          <p className="max-w-[34ch] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8 lg:pb-2">The list follows real agent teams, not a launch calendar.</p>
        </div>
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-5 md:mt-12 md:gap-6 lg:grid-cols-3">
          <Card n={0}>{(p) => <Queue {...p} />}</Card>
          <Card n={1}>{(p) => <Dates {...p} />}</Card>
          <Card n={2}>{(p) => <Optin {...p} />}</Card>
        </div>
      </div>
    </section>
  );
}
