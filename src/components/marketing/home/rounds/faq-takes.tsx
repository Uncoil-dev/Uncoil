"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, BODY, EASE, H2, H3, LABEL, SECTION, WRAP, primary } from "../ui";
import { DOUBTS, type Doubt } from "./faq-data";

const LINK = `inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 hover:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 ${LABEL}`;
const PANEL = "border-2 border-[#090909] bg-[#090909] text-[#eceae3] shadow-[12px_12px_0_0_#090909]";

/** A 12x12 pixel sprite. `yellow` false draws its accent pixels in the text colour. */
export function Sprite({ rows, yellow = false, className = "size-6" }: { rows: readonly string[]; yellow?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 12 12" shapeRendering="crispEdges" className={`shrink-0 ${className}`} aria-hidden="true">
      {rows.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" && yellow ? "#f4d44d" : "currentColor"} />)))}
    </svg>
  );
}

function Topic({ d, className = "" }: { d: Doubt; className?: string }) {
  return <span className={`inline-flex items-center gap-2 ${LABEL} ${className}`}><Sprite rows={d.icon} className="size-5" />{d.topic}</span>;
}

function Code({ d }: { d: Doubt }) {
  return (
    <div className="border-t border-[#eceae3]/20 px-5 py-4">
      <p className={`text-[#eceae3]/55 ${LABEL}`}>{d.codeLabel}</p>
      <pre className="mt-3 overflow-x-auto font-mono text-[13px] leading-6 text-[#eceae3]/90">{d.code.join("\n")}</pre>
    </div>
  );
}

/** 1 · Pick a doubt on the left; the black panel answers it with one figure, the answer and the proof. */
export function FaqPicker() {
  const [id, setId] = useState(DOUBTS[0].id);
  const d = DOUBTS.find((x) => x.id === id)!;
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="faq1-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">Before you try it</Eyebrow>
        <div className={`${AFTER_EYEBROW} grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14`}>
          <div>
            <h2 id="faq1-title" className={H2}>Five fair questions.</h2>
            <div role="tablist" aria-label="Questions" className="mt-8 grid border-t-2 border-[#090909]">
              {DOUBTS.map((x) => (
                <button key={x.id} role="tab" aria-selected={x.id === id} onClick={() => setId(x.id)}
                  className={`flex min-h-14 items-center gap-4 border-b-2 border-[#090909] px-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${x.id === id ? "bg-[#f4d44d]" : "hover:bg-black/5"}`}>
                  <Sprite rows={x.icon} className="size-6" />
                  <span className="flex-1 text-[17px] font-medium leading-6">{x.question}</span>
                  <span className={`text-black/55 ${LABEL}`}>{x.topic}</span>
                </button>
              ))}
            </div>
          </div>
          <motion.div key={d.id} role="tabpanel" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }} className={`${PANEL} self-start`}>
            <div className="px-5 pb-6 pt-5">
              <Topic d={d} className="text-[#eceae3]/60" />
              <p className="mt-6 font-pixel text-[clamp(3.5rem,7vw,6.5rem)] leading-[0.85] tracking-[-0.06em]">{d.figure}</p>
              <p className={`mt-3 text-[#eceae3]/60 ${LABEL}`}>{d.figureNote}</p>
              <p className="mt-6 max-w-xl text-[16px] leading-7 text-[#eceae3]/90">{d.answer}</p>
            </div>
            <Code d={d} />
            <div className="border-t border-[#eceae3]/20 px-5 py-2"><Link href={d.href} className={LINK}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link></div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

/** 2 · Five columns, one big figure each; the figures rise in one after another. */
export function FaqFigures() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const calm = useCalm();
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="faq2-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">The short answers</Eyebrow>
        <h2 id="faq2-title" className={`${AFTER_EYEBROW} max-w-4xl ${H2}`}>What people ask first.</h2>
        <div ref={ref} className="mt-10 grid border-y-2 border-[#090909] sm:grid-cols-2 lg:grid-cols-5 md:mt-14">
          {DOUBTS.map((d, i) => (
            <div key={d.id} className="flex flex-col border-b-2 border-[#090909] p-5 last:border-b-0 lg:border-b-0 lg:border-r-2 lg:last:border-r-0">
              <Topic d={d} className="text-black/60" />
              <p className="mt-5 min-h-12 text-[17px] font-medium leading-6">{d.question}</p>
              <motion.p initial={false} animate={calm || seen ? { opacity: 1, y: 0 } : { opacity: 0, y: 24 }} transition={{ duration: 0.6, delay: calm ? 0 : i * 0.12, ease: EASE }}
                className="mt-6 font-pixel text-[clamp(2.6rem,3.6vw,3.6rem)] leading-[0.85] tracking-[-0.06em]">{d.figure}</motion.p>
              <p className={`mt-2 text-black/55 ${LABEL}`}>{d.figureNote}</p>
              <p className="mt-5 flex-1 text-[15px] leading-6 text-black/75">{d.answer}</p>
              <Link href={d.href} className={`mt-4 ${LINK}`}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </div>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap items-center gap-6">
          <Link href="/sign-up" className={primary("cream")}>Start free <ArrowRight className="size-4" aria-hidden="true" /></Link>
          <Link href="/docs" className={LINK}>More in the docs <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}

/** 3 · The questions as a run in the trace tree: each one a step that passed; open a step for its answer. */
export function FaqRun() {
  const [open, setOpen] = useState<string | null>(DOUBTS[0].id);
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="faq3-title">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14`}>
        <div>
          <Eyebrow n="08" on="cream">Checked like a run</Eyebrow>
          <h2 id="faq3-title" className={`${AFTER_EYEBROW} ${H2}`}>Your doubts, traced.</h2>
          <p className={`mt-6 max-w-md text-black/75 ${BODY}`}>The five things people check before they add Uncoil, laid out the way a run looks inside it. Open a step to see the answer.</p>
        </div>
        <div className={PANEL}>
          <div className="flex items-center justify-between border-b border-[#eceae3]/20 px-5 py-3">
            <span className="font-mono text-[13px]">before-you-sign-up</span>
            <span className={`text-[#eceae3]/60 ${LABEL}`}>5 steps · 0 errors</span>
          </div>
          <ul>
            {DOUBTS.map((d) => {
              const isOpen = open === d.id;
              return (
                <li key={d.id} className={`border-l-4 ${isOpen ? "border-[#f4d44d] bg-[#eceae3]/[0.06]" : "border-transparent"}`}>
                  <button aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : d.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#eceae3]">
                    <Sprite rows={d.icon} className="size-5" />
                    <span className="flex-1 text-[15px]">{d.question}</span>
                    <span className="font-mono text-[12px] text-[#eceae3]/60">{d.figure}</span>
                    <span className={`text-[#eceae3]/60 ${LABEL}`}>ok</span>
                  </button>
                  {isOpen ? (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.3, ease: EASE }} className="overflow-hidden">
                      <p className="max-w-xl px-5 pb-3 pl-[3.25rem] text-[15px] leading-6 text-[#eceae3]/85">{d.answer}</p>
                      <pre className="mx-5 mb-4 ml-[3.25rem] overflow-x-auto border border-[#eceae3]/20 px-3 py-2 font-mono text-[12px] leading-5 text-[#eceae3]/80">{d.code.join("\n")}</pre>
                    </motion.div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** 4 · One question at a time as a big headline, the answer beside its proof; arrows walk through all five. */
export function FaqCards() {
  const [i, setI] = useState(0);
  const d = DOUBTS[i];
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="faq4-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream"><span id="faq4-title">Questions · {i + 1} of {DOUBTS.length}</span></Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-wrap gap-2`}>
          {DOUBTS.map((x, j) => (
            <button key={x.id} onClick={() => setI(j)} aria-pressed={j === i} className={`inline-flex min-h-11 items-center gap-2 border-2 border-[#090909] px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${j === i ? "bg-[#090909] text-[#eceae3]" : "hover:bg-black/5"} ${LABEL}`}>
              <Sprite rows={x.icon} className="size-4" />{x.topic}
            </button>
          ))}
        </div>
        <motion.div key={d.id} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, ease: EASE }} className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-14">
          <div>
            <h2 className={H2}>{d.question}</h2>
            <p className={`mt-6 max-w-xl text-black/75 ${BODY}`}>{d.answer}</p>
            <div className="mt-8 flex flex-wrap items-center gap-6">
              <button onClick={() => setI((i + 1) % DOUBTS.length)} className={primary("cream")}>Next question <ArrowRight className="size-4" aria-hidden="true" /></button>
              <Link href={d.href} className={LINK}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </div>
          </div>
          <div className={`${PANEL} self-start`}>
            <div className="px-5 pb-5 pt-5">
              <Topic d={d} className="text-[#eceae3]/60" />
              <p className="mt-5 font-pixel text-[clamp(3rem,5vw,4.75rem)] leading-[0.85] tracking-[-0.06em]">{d.figure}</p>
              <p className={`mt-2 text-[#eceae3]/60 ${LABEL}`}>{d.figureNote}</p>
            </div>
            <Code d={d} />
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/** A pixel box whose tick draws in when the row scrolls into view. */
function Tick({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 11 11" shapeRendering="crispEdges" className="size-9 shrink-0 md:size-11" aria-hidden="true">
      <path d="M0 0h11v11H0z M1 1v9h9V1z" fill="currentColor" fillRule="evenodd" />
      {[[2, 5], [2, 6], [3, 6], [3, 7], [4, 7], [4, 8], [5, 6], [5, 7], [6, 5], [6, 6], [7, 4], [7, 5], [8, 3], [8, 4]].map(([x, y], k) => (
        <motion.rect key={k} x={x} y={y} width="1" height="1" fill="currentColor" initial={false} animate={{ opacity: on ? 1 : 0 }} transition={{ duration: 0.05, delay: on ? 0.2 + k * 0.03 : 0 }} />
      ))}
    </svg>
  );
}

function CheckRow({ d }: { d: Doubt }) {
  const ref = useRef<HTMLLIElement>(null);
  const seen = useInView(ref, { once: true, margin: "-35% 0px -35% 0px" });
  const calm = useCalm();
  return (
    <li ref={ref} className="grid gap-4 border-b-2 border-[#090909] py-6 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] md:items-start md:gap-8">
      <Tick on={calm || seen} />
      <div>
        <Topic d={d} className="text-black/55" />
        <h3 className={`mt-3 ${H3}`}>{d.question}</h3>
      </div>
      <div>
        <p className="text-[16px] leading-7 text-black/75">{d.answer}</p>
        <Link href={d.href} className={`mt-2 ${LINK}`}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </li>
  );
}

/** 5 · A checklist: each doubt ticks itself off as you scroll past it, ending on one yellow button. */
export function FaqChecklist() {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="faq5-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">Before you sign up</Eyebrow>
        <h2 id="faq5-title" className={`${AFTER_EYEBROW} max-w-4xl ${H2}`}>Tick these off first.</h2>
        <ul className="mt-10 border-t-2 border-[#090909] md:mt-14">
          {DOUBTS.map((d) => <CheckRow key={d.id} d={d} />)}
        </ul>
        <div className="mt-10 flex flex-wrap items-center gap-6">
          <Link href="/sign-up" className={primary("cream")}>All clear, start free <ArrowRight className="size-4" aria-hidden="true" /></Link>
          <Link href="/docs" className={LINK}>More in the docs <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}

export const FAQ_TAKES = [FaqPicker, FaqFigures, FaqRun, FaqCards, FaqChecklist] as const;
