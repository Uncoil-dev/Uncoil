"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import type { Comparison } from "@/lib/seo-pages";
import { BODY, H2, LABEL, WRAP, EASE, primary, secondary } from "@/components/marketing/home/ui";
import { GRAIN } from "@/components/marketing/home/paper";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { useCalm } from "@/components/marketing/home/use-calm";
import { PAPER } from "./compare-ground";

// The moving parts of the compare pages. Data comes in as props: this file must not import the
// content modules, so nothing server-side ends up in the browser bundle.

type Plan = { name: string; price: string; includes: string };

const PAD = "px-5 py-12 md:px-10 md:py-16";


/** Plays once: true from the moment the block is mostly on screen, and stays true. */
function useSeen<T extends Element>(amount = 0.35) {
  const ref = useRef<T>(null);
  const seen = useInView(ref, { once: true, amount });
  return [ref, seen] as const;
}

/** The top's own marks: a ruler on the top edge, the column guides and crop marks round the content. */
function TopMarks() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 hidden md:block">
      <svg className="absolute left-0 top-0 h-3 w-full" preserveAspectRatio="none">
        <defs>
          <pattern id="compare-ruler" width="24" height="12" patternUnits="userSpaceOnUse">
            <path d="M0.5 0 V12 M12.5 0 V5" stroke="rgba(9,9,9,0.28)" />
          </pattern>
        </defs>
        <rect width="100%" height="12" fill="url(#compare-ruler)" />
      </svg>
      <span className="absolute inset-x-0 top-3 h-px bg-[#090909]/25" />
      <span className="absolute left-1/2 top-0 h-full w-full max-w-[1362px] -translate-x-1/2 border-x border-[#090909]/[0.09]" />
      <svg className="absolute left-[2%] top-16 w-[260px]" viewBox="0 0 100 100">
        <path d="M0 100 V0 H100" fill="none" stroke="rgba(9,9,9,0.18)" strokeWidth="0.5" />
        <path d="M0 70 A30 30 0 0 1 30 100 M0 40 A60 60 0 0 1 60 100" fill="none" stroke="rgba(9,9,9,0.12)" strokeWidth="0.5" />
      </svg>
    </div>
  );
}

/** The light top of a compare page: pixel title with the shadowed period, one line, actions, then the picker or the short answer. */
export function CompareTop({ title, lede, meta, actions, children }: { title: string; lede: string; meta?: ReactNode; actions: ReactNode; children?: ReactNode }) {
  const calm = useCalm();
  const fade = (d: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: calm ? { duration: 0 } : { duration: 0.9, delay: d, ease: EASE } });
  return (
    <section aria-labelledby="compare-title" className="relative isolate overflow-hidden text-[#090909]" style={PAPER}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-20" style={GRAIN} />
      <TopMarks />
      <div className={`relative ${WRAP} px-5 pb-14 pt-14 md:px-10 md:pb-20 md:pt-20`}>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <motion.h1 {...fade(0.05)} id="compare-title" className="font-pixel text-[clamp(3rem,7vw,6.5rem)] normal-case leading-[0.88] tracking-[-0.07em] text-balance">
            {title}
            <span className="text-[#f4d44d] [text-shadow:3px_3px_0_#090909]">.</span>
          </motion.h1>
          <motion.div {...fade(0.18)}>
            <p className="max-w-[36rem] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">{lede}</p>
            {meta}
            <div className="mt-7 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">{actions}</div>
          </motion.div>
        </div>
        {children && (
          <motion.div {...fade(0.3)} className="mt-12 md:mt-16">
            {children}
          </motion.div>
        )}
      </div>
    </section>
  );
}

/** The real failed run, in the picture's own pixels. Each note moves the yellow frame to its part. */
const RUN = { src: "/images/product-screens/trace-4.webp", w: 2000, h: 958 };
const NOTES = [
  { title: "Time and cost per step", text: "Every model call shows its time, cost and tokens. The run adds them up along the top.", mark: { x: 12, y: 70, w: 680, h: 44 } },
  { title: "The error, in full", text: "Open a step to read the error, its stack trace and the input the step got.", mark: { x: 1086, y: 371, w: 898, h: 386 } },
  { title: "The step that broke", text: "The failed tool call is marked in the tree, in order, between the model calls around it.", mark: { x: 4, y: 616, w: 1066, h: 76 } },
] as const;

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** One real run, on a night panel: the notes take turns once, moving a yellow frame on the picture; pointing at a note picks it. */
export function TraceRun({ name }: { name?: string }) {
  const calm = useCalm();
  const [ref, seen] = useSeen<HTMLDivElement>(0.4);
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!seen || held || calm || on >= NOTES.length - 1) return;
    const t = setTimeout(() => setOn((i) => i + 1), 2600);
    return () => clearTimeout(t);
  }, [seen, held, calm, on]);
  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };
  const m = NOTES[calm ? NOTES.length - 1 : on].mark;
  return (
    <section aria-labelledby="one-run" className={`relative isolate overflow-hidden bg-[#090909] text-[#eceae3] ${PAD}`}>
      <DarkField />
      <div ref={ref} className={`relative ${WRAP} grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:items-center lg:gap-14`}>
        <div>
          <h2 id="one-run" className={H2}>One run, every step.</h2>
          <p className={`mt-6 max-w-[34ch] text-[#eceae3]/75 ${BODY}`}>
            {name
              ? `A real failed run in Uncoil. Send the same run to ${name} and put the two next to each other.`
              : "A real failed run in Uncoil: model calls and tool calls in order, with what each cost and the step that broke."}
          </p>
          <ul className="mt-8 grid gap-2" onMouseLeave={() => setHeld(false)}>
            {NOTES.map((n, i) => (
              <li key={n.title}>
                <button
                  type="button"
                  aria-pressed={on === i}
                  onClick={() => pick(i)}
                  onMouseEnter={() => pick(i)}
                  onFocus={() => pick(i)}
                  className={`grid w-full grid-cols-[0.75rem_1fr] gap-4 border-l-2 py-3 pl-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${on === i ? "border-[#f4d44d]" : "border-[#eceae3]/20 text-[#eceae3]/55 hover:text-[#eceae3]/85"}`}
                >
                  <span aria-hidden="true" className={`mt-1.5 size-3 ${on === i ? "bg-[#f4d44d]" : "bg-[#eceae3]/25"}`} />
                  <span>
                    <span className="block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{n.title}</span>
                    {/* Every note keeps its text in the layout so the list never changes height. */}
                    <span className={`mt-2 block text-[15px] leading-6 ${on === i ? "text-[#eceae3]/80" : "text-[#eceae3]/45"}`}>{n.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <figure className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute -inset-4 border border-dashed border-[#eceae3]/15 md:-inset-6" />
          <div className="relative border-2 border-[#eceae3]/25 shadow-[10px_10px_0_0_#f4d44d]">
            <div className="relative" style={{ aspectRatio: `${RUN.w} / ${RUN.h}` }}>
              <Image src={RUN.src} alt="A failed run in Uncoil: the order-status agent's five steps in a tree, the lookup_order tool call marked as failed with a ValidationError, and the error with its suggested fix open on the right." width={RUN.w} height={RUN.h} unoptimized className="absolute inset-0 size-full" />
              <span
                aria-hidden="true"
                className="absolute border-[3px] border-[#f4d44d] transition-all duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
                style={{ left: pct(m.x, RUN.w), top: pct(m.y, RUN.h), width: pct(m.w, RUN.w), height: pct(m.h, RUN.h) }}
              />
            </div>
          </div>
          <figcaption className={`mt-6 text-[#eceae3]/55 ${LABEL}`}>From the demo project. <a href={appHref("/demo/project")} className="underline underline-offset-4 hover:text-[#f4d44d]">Open it yourself</a></figcaption>
        </figure>
      </div>
    </section>
  );
}

function PlanTile({ name, price, includes, hot, seen, i }: { name: string; price: string; includes: string; hot?: boolean; seen: boolean; i: number }) {
  const calm = useCalm();
  return (
    <motion.li
      initial={{ opacity: 0, y: 16 }}
      animate={seen || calm ? { opacity: 1, y: 0 } : undefined}
      transition={calm ? { duration: 0 } : { duration: 0.5, delay: i * 0.08, ease: EASE }}
      className={`flex flex-col border-2 p-5 ${hot ? "border-[#eceae3] bg-[#eceae3] text-[#090909] shadow-[6px_6px_0_0_#f4d44d]" : "border-[#eceae3]/30 bg-[#090909]"}`}
    >
      <p className={`${LABEL} ${hot ? "text-[#090909]/65" : "text-[#eceae3]/60"}`}>{name}</p>
      <p className="mt-3 font-pixel text-[1.9rem] leading-none tracking-[-0.05em]">{price}</p>
      <p className={`mt-3 text-[14px] leading-6 ${hot ? "text-[#090909]/75" : "text-[#eceae3]/70"}`}>{includes}</p>
    </motion.li>
  );
}

/** What it costs: Uncoil's plans, and on a comparison page the other tool's published plans above them, dated. */
export function CostView({ c, plans }: { c?: Comparison; plans: readonly Plan[] }) {
  const [ref, seen] = useSeen<HTMLDivElement>(0.25);
  const them = c?.plans;
  const row = (label: string, sub: string, tiles: ReactNode, cols: string) => (
    <div className="grid gap-4 border-t-2 border-[#eceae3]/15 pt-6 lg:grid-cols-[11rem_1fr] lg:gap-8">
      <div>
        <p className="font-pixel text-[2rem] leading-none tracking-[-0.05em]">{label}</p>
        <p className={`mt-2 text-[#eceae3]/55 ${LABEL}`}>{sub}</p>
      </div>
      <ul className={`grid gap-3 sm:grid-cols-2 ${cols}`}>{tiles}</ul>
    </div>
  );
  return (
    <section aria-labelledby="cost" className={`relative isolate overflow-hidden bg-[#090909] text-[#eceae3] ${PAD}`}>
      <DarkField />
      <div ref={ref} className={`relative ${WRAP}`}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="cost" className={H2}>{them ? "What each one costs." : "What would Uncoil cost?"}</h2>
          <p className={`max-w-[40ch] text-[#eceae3]/75 ${BODY}`}>
            {c?.unitNote ?? "Other tools count usage in other units, so put your own traffic through the bill calculator before you compare prices."}
          </p>
        </div>
        <div className="mt-10 grid gap-6 md:mt-12">
          {them && c &&
            row(
              c.name,
              c.asOf ? `From their site, ${c.asOf}` : "From their site",
              them.map((p, i) => <PlanTile key={p.name} {...p} seen={seen} i={i} />),
              them.length > 3 ? "lg:grid-cols-4" : "lg:grid-cols-3",
            )}
          {row(
            "Uncoil",
            "Flat monthly price",
            plans.map((p, i) => <PlanTile key={p.name} {...p} hot={i === 1} seen={seen} i={i + (them?.length ?? 0)} />),
            them && them.length > 3 ? "lg:grid-cols-4" : "lg:grid-cols-3",
          )}
        </div>
        <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
          <Link href="/tools/ai-observability-cost-calculator" className={primary("ink")}>
            Compare your bill <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <Link href="/pricing" className={secondary("ink")}>All Uncoil plans</Link>
        </div>
      </div>
    </section>
  );
}

type Step = { title?: string; text: string };

/** The plain way in: run Uncoil next to the current tool. */
const ALONGSIDE: readonly Step[] = [
  { title: "Your agent", text: "Sends spans over OpenTelemetry or the TypeScript and Python SDKs." },
  { title: "Current tool", text: "Keeps running. Nothing in it changes, and old traces stay there." },
  { title: "Uncoil", text: "Gets the same runs. Instrumentation that exports OpenTelemetry only needs a new endpoint and key." },
  { title: "You compare", text: "Look at runs and tool calls side by side for a week, then switch one off." },
];

/** How hard is switching: the steps as boxes joined by arrows that light up once, in order, as they come into view. */
export function MoveOver({ c }: { c?: Comparison }) {
  const calm = useCalm();
  const [ref, seen] = useSeen<HTMLOListElement>(0.4);
  const steps: readonly Step[] = c?.switching ? c.switching.map((text) => ({ text })) : ALONGSIDE;
  const [step, setLit] = useState(-1);
  const lit = calm ? steps.length - 1 : step;
  useEffect(() => {
    if (!seen || calm || lit >= steps.length - 1) return;
    const t = setTimeout(() => setLit((i) => i + 1), step < 0 ? 150 : 650);
    return () => clearTimeout(t);
  }, [seen, calm, lit, step, steps.length]);
  return (
    <section aria-labelledby="move-over" className={PAD}>
      <div className={WRAP}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end lg:gap-14">
          <h2 id="move-over" className={H2}>{c?.switching ? `Moving from ${c.name}.` : "Run it next to your current tool."}</h2>
          <p className={`max-w-[40ch] text-[#090909]/70 ${BODY}`}>
            {c?.switching ? "Add Uncoil next to your current tool. Run both on the same traffic before you turn anything off." : "Send traces to both for a week. Old traces stay in the old tool."}
          </p>
        </div>
        <ol ref={ref} className={`mt-10 grid gap-3 md:mt-12 md:gap-10 ${steps.length > 3 ? "md:grid-cols-2 lg:grid-cols-4" : "md:grid-cols-3"}`}>
          {steps.map((s, i) => (
            <li key={s.text} className="relative">
              <div
                className={`flex h-full flex-col border-2 border-[#090909] p-5 transition-colors duration-500 ${i <= lit ? (i === steps.length - 1 ? "bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#090909]" : "bg-[#090909] text-[#eceae3]") : "bg-[#eceae3] text-[#090909]"}`}
              >
                <p className={`${LABEL} ${i <= lit && i !== steps.length - 1 ? "text-[#eceae3]/60" : "text-[#090909]/60"}`}>Step {i + 1}</p>
                {s.title && <p className="mt-3 font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{s.title}</p>}
                <p className="mt-3 text-[15px] leading-6">{s.text}</p>
              </div>
              {i < steps.length - 1 && (
                <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 lg:block">
                  <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke="#090909" strokeOpacity={i < lit ? 1 : 0.35} strokeWidth="1.5" />
                </svg>
              )}
            </li>
          ))}
        </ol>
        <div className="mt-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
            <Link href="/docs/switching" className={primary("cream")}>
              How to switch <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <a href={appHref("/demo/project")} className={secondary("cream")}>See Uncoil live</a>
          </div>
          {c?.sources && (
            <div>
              <p className={`text-[#090909]/55 ${LABEL}`}>Sources, read {c.asOf}</p>
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                {c.sources.map((src) => (
                  <li key={src.href}>
                    <a href={src.href} rel="noopener noreferrer" target="_blank" className="inline-flex min-h-8 items-center text-[14px] underline decoration-[#090909]/30 underline-offset-4 hover:decoration-[#090909]">{src.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

