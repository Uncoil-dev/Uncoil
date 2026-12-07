"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion, useInView, useMotionValue, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { Eyebrow } from "../eyebrow";
import { segment } from "../math";
import { useCalm } from "../use-calm";
import { BODY, EASE, H2, LABEL, SECTION, WRAP, secondary } from "../ui";
import { DOUBTS, type Doubt } from "./faq-data";

const LINK = `inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4 hover:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 ${LABEL}`;
const GIANT = "font-pixel normal-case leading-[0.86] tracking-[-0.06em]";

/** A 12x12 pixel sprite; "y" cells are drawn yellow only when asked. */
export function Sprite({ rows, yellow = false, className = "size-6" }: { rows: readonly string[]; yellow?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 12 12" shapeRendering="crispEdges" className={`shrink-0 ${className}`} aria-hidden="true">
      {rows.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" && yellow ? "#f4d44d" : "currentColor"} />)))}
    </svg>
  );
}

/** The five topics as labelled icons; the current one is filled. */
function Rail({ at, onPick }: { at: number; onPick?: (i: number) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {DOUBTS.map((d, i) => (
        <button key={d.id} type="button" onClick={() => onPick?.(i)} aria-pressed={i === at}
          className={`inline-flex min-h-11 items-center gap-2 border-2 border-[#090909] px-3 transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL} ${i === at ? "bg-[#090909] text-[#eceae3]" : "text-black/70 hover:bg-black/5"}`}>
          <Sprite rows={d.icon} className="size-4" />{d.topic}
        </button>
      ))}
    </div>
  );
}

/* 1 · Dissolve ---------------------------------------------------------------------------- */

const DW = 520;
const DH = 112;
const BUILDS = DOUBTS.slice(1).map((d, k) => (family: string) => ({ from: textPoints(DOUBTS[k].figure, DW, DH, family, 92), to: textPoints(d.figure, DW, DH, family, 92) }));
const HOLD = 0.3;

function Morph({ k, p, calm }: { k: number; p: MotionValue<number>; calm: boolean }) {
  const t = useTransform(p, (v) => segment(v * (DOUBTS.length - 1) - k, HOLD, 1 - HOLD));
  const still = useMotionValue(0);
  return <DissolveCanvas width={DW} height={DH} build={BUILDS[k]} progress={calm ? still : t} label={`${DOUBTS[k].figure}, then ${DOUBTS[k + 1].figure}`} />;
}

/** 1 · Scroll through five doubts: each giant answer dissolves pixel by pixel into the next. */
export function FaqDissolve() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const [stage, setStage] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => setStage(v * (DOUBTS.length - 1)));
  const at = Math.round(stage);
  const pair = Math.min(DOUBTS.length - 2, Math.floor(stage));
  const d = DOUBTS[at];
  const jump = (i: number) => {
    const el = ref.current;
    if (el) window.scrollTo({ top: el.offsetTop + (i / (DOUBTS.length - 1)) * (el.offsetHeight - window.innerHeight), behavior: calm ? "auto" : "smooth" });
  };

  return (
    <section aria-labelledby="faq1-title" className="text-[#090909]">
      <div ref={ref} className="relative h-[360vh]">
        <div className={`sticky top-0 flex min-h-svh flex-col justify-center ${SECTION}`}>
          <div className={WRAP}>
            <Eyebrow n="08" on="cream"><span id="faq1-title">Questions · {at + 1} of {DOUBTS.length}</span></Eyebrow>
            <AnimatePresence mode="wait">
              <motion.h2 key={d.id} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -18 }} transition={{ duration: 0.35, ease: EASE }}
                className={`mt-8 max-w-[18ch] ${H2}`}>{d.question}</motion.h2>
            </AnimatePresence>
            <div className="mt-6 grid items-end gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] lg:gap-12">
              <div className="-ml-2">
                {BUILDS.map((_, k) => <div key={k} className={k === pair ? "block" : "hidden"}><Morph k={k} p={scrollYProgress} calm={calm} /></div>)}
              </div>
              <AnimatePresence mode="wait">
                <motion.div key={d.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
                  <p className={`text-black/55 ${LABEL}`}>{d.figureNote}</p>
                  <p className={`mt-3 text-black/80 ${BODY}`}>{d.answer}</p>
                  <Link href={d.href} className={`mt-3 ${LINK}`}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
                </motion.div>
              </AnimatePresence>
            </div>
            <div className="mt-8"><Rail at={at} onPick={jump} /></div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* 2 · Flip board -------------------------------------------------------------------------- */

const BOARD = [["SPEED", "0.02 MS"], ["DATA", "FRANKFURT"], ["PRICE", "$0 TO START"], ["CODE", "MIT"], ["SETUP", "1 LINE"]] as const;
const COLS = 11;
const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$.";

/** One row of flip cells: every cell spins through letters, then lands left to right. */
function Flaps({ text, run, yellow }: { text: string; run: number; yellow: boolean }) {
  const calm = useCalm();
  const target = text.padEnd(COLS, " ").slice(0, COLS);
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (calm || run === 0) return;
    const start = performance.now();
    const id = setInterval(() => {
      const ms = performance.now() - start;
      setShown([...target].map((c, i) => (ms > 280 + i * 70 ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(""));
      if (ms > 280 + COLS * 70) clearInterval(id);
    }, 45);
    return () => clearInterval(id);
  }, [run, target, calm]);
  return (
    <span className="grid grid-cols-[repeat(11,minmax(0,1fr))] gap-1" aria-label={text}>
      {[...shown].map((c, i) => (
        <span key={i} aria-hidden="true" className={`relative grid aspect-[3/4] place-items-center bg-[#1d1d1b] ${GIANT} text-[clamp(1.4rem,3vw,2.9rem)] ${yellow && target[i] !== " " ? "text-[#f4d44d]" : "text-[#eceae3]"}`}>
          {c}<span className="absolute inset-x-0 top-1/2 h-px bg-[#090909]" />
        </span>
      ))}
    </span>
  );
}

/** 2 · A departures board: the five answers flip into place; pick a row to flip it again and read why. */
export function FaqBoard() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const [at, setAt] = useState(0);
  const [runs, setRuns] = useState<number[]>(() => DOUBTS.map(() => 0));
  const pick = (i: number) => {
    setAt(i);
    setRuns((r) => r.map((n, j) => (j === i ? n + 1 : n)));
  };
  const d = DOUBTS[at];
  return (
    <section className={`text-[#090909] ${SECTION}`} aria-labelledby="faq2-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">Before you board</Eyebrow>
        <h2 id="faq2-title" className={`mt-8 max-w-[18ch] ${H2}`}>Every doubt, on one board.</h2>
        <div ref={ref} className="mt-10 border-2 border-[#090909] bg-[#090909] p-3 shadow-[12px_12px_0_0_#090909] md:p-5">
          <div className={`mb-3 grid grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] gap-4 text-[#eceae3]/55 ${LABEL}`}><span>Question</span><span>Answer</span></div>
          {BOARD.map(([topic, answer], i) => (
            <button key={topic} type="button" onClick={() => pick(i)} aria-pressed={i === at}
              className={`grid w-full grid-cols-[minmax(0,0.42fr)_minmax(0,1fr)] items-center gap-4 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-[#eceae3] ${i === at ? "" : "opacity-80 hover:opacity-100"}`}>
              <span className="flex items-center gap-3 text-[#eceae3]">
                <Sprite rows={DOUBTS[i].icon} className="size-6 md:size-8" />
                <span className={`${GIANT} text-[clamp(1.2rem,2.4vw,2.3rem)]`}>{topic}</span>
              </span>
              <Flaps text={answer} run={seen ? runs[i] + 1 : 0} yellow={i === at} />
            </button>
          ))}
        </div>
        <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
          <p className={`${GIANT} text-[clamp(2rem,3.6vw,3.4rem)]`}>{d.question}</p>
          <div>
            <p className={`text-black/80 ${BODY}`}>{d.answer}</p>
            <Link href={d.href} className={`mt-3 ${LINK}`}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* 3 · Spotlight on the product ------------------------------------------------------------ */

// Each stop frames the part of the real Tracing screen the answer is about, in percent of the picture.
const SPOTS = [
  { box: { x: 42.4, y: 17.6, w: 11.4, h: 12.6 }, note: "Your agent's own latency. Uncoil adds about 0.02 ms per step to it." },
  { box: { x: 66.4, y: 10.6, w: 32.4, h: 5.2 }, note: "Your traces, stored in Frankfurt. Export them any time." },
  { box: { x: 19.8, y: 17.6, w: 11.4, h: 12.6 }, note: "Plans count steps. The first 10,000 a month are free." },
  { box: { x: 0.4, y: 0.4, w: 99.2, h: 99.2 }, note: "Every screen here is in the public code, under MIT." },
  { box: { x: 0.6, y: 45.4, w: 17.2, h: 15.4 }, note: "Model calls, tool calls, retrievals: all from one init()." },
] as const;

/** 3 · The real Tracing screen; a spotlight walks to the spot that answers each doubt. */
export function FaqSpotlight() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % SPOTS.length), 3800);
    return () => clearInterval(id);
  }, [calm, held]);
  const s = SPOTS[at];
  const d = DOUBTS[at];
  return (
    <section className={`text-[#090909] ${SECTION}`} aria-labelledby="faq3-title" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <div className={WRAP}>
        <Eyebrow n="08" on="cream"><span id="faq3-title">Questions, answered in the product</span></Eyebrow>
        <div className="mt-8 grid items-end gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
          <AnimatePresence mode="wait">
            <motion.h2 key={d.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.35, ease: EASE }} className={H2}>{d.question}</motion.h2>
          </AnimatePresence>
          <Rail at={at} onPick={setAt} />
        </div>
        <figure className="relative mt-10 border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#090909]">
          <div className="relative overflow-hidden">
            <Image src="/images/product-screens/tracing-2.webp" alt="The Tracing page of the demo project: trace count, error rate, latency and cost on top, a chart of traces over time, filters on the left and grouped errors below." width={2000} height={985} sizes="(min-width: 1280px) 1280px, 100vw" className="block h-auto w-full" />
            <motion.div aria-hidden="true" className="pointer-events-none absolute outline-4 outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.7)]"
              initial={false} animate={{ left: `${s.box.x}%`, top: `${s.box.y}%`, width: `${s.box.w}%`, height: `${s.box.h}%` }} transition={{ duration: calm ? 0 : 0.8, ease: EASE }} />
            <AnimatePresence mode="wait">
              <motion.div key={at} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, delay: calm ? 0 : 0.45, ease: EASE }}
                className="absolute bottom-4 left-4 max-w-md border-2 border-[#090909] bg-[#eceae3] p-4 text-[#090909] shadow-[6px_6px_0_0_#090909] md:bottom-8 md:left-8 md:p-5">
                <p className={`flex items-center gap-2 text-black/60 ${LABEL}`}><Sprite rows={d.icon} className="size-4" />{d.topic}</p>
                <p className={`mt-3 ${GIANT} text-[clamp(2.2rem,4vw,3.6rem)]`}>{d.figure}</p>
                <p className="mt-3 text-[15px] leading-6 text-black/80">{s.note}</p>
              </motion.div>
            </AnimatePresence>
          </div>
          <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Tracing · demo project</span><span>Example data</span></figcaption>
        </figure>
        <p className={`mt-8 max-w-2xl text-black/75 ${BODY}`}>{d.answer}</p>
      </div>
    </section>
  );
}

/* 4 · The race ---------------------------------------------------------------------------- */

// The demo order-status run's steps in ms (example data); Uncoil records each for about 0.02 ms.
const STEPS = [["gpt-4.1-mini", 491], ["get_customer", 125], ["lookup_order", 69], ["gpt-4.1", 1220]] as const;
const TOTAL = STEPS.reduce((n, [, ms]) => n + ms, 0);
const EXTRA = STEPS.length * 0.02;
const MARQUEE = [["Stored in Frankfurt", 1], ["$0 to start", 2], ["MIT license", 3], ["One line to set up", 4]] as const;

function RaceBar({ label, go, extra, calm }: { label: string; go: boolean; extra: boolean; calm: boolean }) {
  return (
    <div>
      <p className={`flex justify-between ${LABEL}`}><span>{label}</span><span className="tabular-nums">{go ? `${((TOTAL + (extra ? EXTRA : 0)) / 1000).toFixed(5)} s` : "…"}</span></p>
      <div className="mt-2 flex h-14 border-2 border-[#090909] bg-[#090909] md:h-20">
        {STEPS.map(([name, ms], i) => (
          <motion.div key={name} className="relative flex items-center overflow-hidden border-r-2 border-[#090909] bg-[#eceae3] last:border-r-0" style={{ width: `${(ms / TOTAL) * 100}%` }}
            initial={false} animate={{ clipPath: go ? "inset(0 0% 0 0)" : "inset(0 100% 0 0)" }} transition={{ duration: calm ? 0 : 0.5, delay: go && !calm ? i * 0.4 : 0, ease: "linear" }}>
            <span className="truncate px-2 font-mono text-[11px] text-black/75">{name}</span>
            {extra ? <span className="absolute right-0 top-0 h-full w-px bg-[#f4d44d]" /> : null}
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/** 4 · The same run raced twice, with and without Uncoil; a loupe hunts for the difference. */
export function FaqRace() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const go = calm || seen;
  return (
    <section className={`overflow-hidden text-[#090909] ${SECTION}`} aria-labelledby="faq4-title">
      <div className={WRAP}>
        <Eyebrow n="08" on="cream">The first question everyone asks</Eyebrow>
        <h2 id="faq4-title" className={`mt-8 ${GIANT} text-[clamp(3.2rem,8vw,8rem)]`}>Will it slow<br />my agent down?</h2>
        <div ref={ref} className="relative mt-12 grid gap-6 lg:mr-[17rem]">
          <RaceBar label="One run of your agent" go={go} extra={false} calm={calm} />
          <RaceBar label="The same run, traced by Uncoil" go={go} extra calm={calm} />
          <motion.div aria-hidden="true" initial={false} animate={go ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.6 }} transition={{ duration: calm ? 0 : 0.5, delay: calm ? 0 : 1.9, ease: EASE }}
            className="grid size-52 place-items-center border-4 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909] lg:absolute lg:-right-[17rem] lg:top-1/2 lg:-translate-y-1/2">
            <div className="text-center">
              <div className="mx-auto flex h-16 w-32 items-stretch border-2 border-[#090909]"><span className="flex-1 bg-[#eceae3]" /><span className="w-3 bg-[#f4d44d]" /><span className="flex-1 border-l-2 border-[#090909] bg-[#eceae3]" /></div>
              <p className={`mt-3 ${GIANT} text-[2.1rem]`}>+0.02 ms</p>
              <p className={`mt-1 text-black/60 ${LABEL}`}>per step, zoomed in</p>
            </div>
          </motion.div>
        </div>
        <p className={`mt-8 max-w-2xl text-black/80 ${BODY}`}>{DOUBTS[0].answer}</p>
      </div>
      <div className="mt-14 border-y-2 border-[#090909] py-6" aria-label={MARQUEE.map(([m]) => m).join(". ")}>
        <motion.div aria-hidden="true" className="flex w-max whitespace-nowrap" animate={calm ? undefined : { x: ["0%", "-50%"] }} transition={{ duration: 26, repeat: Infinity, ease: "linear" }}>
          {[...MARQUEE, ...MARQUEE].map(([m, icon], i) => (
            <span key={i} className={`flex items-center gap-6 pr-12 ${GIANT} text-[clamp(2.4rem,5vw,4.5rem)]`}><Sprite rows={DOUBTS[icon].icon} className="size-10 md:size-14" />{m}</span>
          ))}
        </motion.div>
      </div>
      <div className={`${WRAP} mt-6`}><Link href="/docs" className={LINK}>Every answer in the docs <ArrowRight className="size-3.5" aria-hidden="true" /></Link></div>
    </section>
  );
}

/* 5 · The ask bar ------------------------------------------------------------------------- */

function useTyped(text: string, run: number, still: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (still) return;
    let v = 0;
    const id = setInterval(() => {
      v = Math.min(text.length, v + 1);
      setN(v);
      if (v === text.length) clearInterval(id);
    }, 42);
    return () => clearInterval(id);
  }, [text, run, still]);
  return still ? text : text.slice(0, n);
}

function Answer({ d }: { d: Doubt }) {
  return (
    <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45, ease: EASE }}
      className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
      <div>
        <p className={`${GIANT} text-[clamp(4rem,10vw,9.5rem)]`}>{d.figure}</p>
        <p className={`mt-3 text-black/55 ${LABEL}`}>{d.figureNote}</p>
      </div>
      <div className="self-end">
        <p className={`text-black/80 ${BODY}`}>{d.answer}</p>
        <pre className="mt-5 overflow-x-auto border-2 border-[#090909] bg-[#090909] px-4 py-3 font-mono text-[13px] leading-6 text-[#eceae3]/90 shadow-[6px_6px_0_0_#090909]">{d.code.join("\n")}</pre>
        <Link href={d.href} className={`mt-3 ${LINK}`}>{d.linkLabel} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
      </div>
    </motion.div>
  );
}

/** 5 · A huge ask bar types each doubt itself, presses enter, and the answer lands in giant type. */
export function FaqAsk() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-160px" });
  const [at, setAt] = useState(0);
  const [run, setRun] = useState(0);
  const d = DOUBTS[at];
  const typed = useTyped(d.question, run, calm || !seen);
  const done = typed.length === d.question.length;
  useEffect(() => {
    if (calm || !seen || !done) return;
    const id = setTimeout(() => {
      setAt((n) => (n + 1) % DOUBTS.length);
      setRun((r) => r + 1);
    }, 5600);
    return () => clearTimeout(id);
  }, [calm, seen, done, at]);
  return (
    <section className={`text-[#090909] ${SECTION}`} aria-labelledby="faq5-title">
      <div className={WRAP} ref={ref}>
        <Eyebrow n="08" on="cream"><span id="faq5-title">Ask before you sign up</span></Eyebrow>
        <div className="mt-8 flex items-center gap-4 border-4 border-[#090909] bg-[#eceae3] px-5 py-5 shadow-[10px_10px_0_0_#090909] md:px-8 md:py-7">
          <p className={`min-h-[1em] flex-1 ${GIANT} text-[clamp(1.9rem,4.6vw,4.4rem)]`} aria-label={d.question}>
            <span aria-hidden="true">{typed}</span><span aria-hidden="true" className="ml-1 inline-block h-[0.8em] w-[0.42em] translate-y-[0.08em] animate-pulse bg-[#f4d44d]" />
          </p>
          <span className={`hidden border-2 border-[#090909] px-3 py-2 md:block ${LABEL} ${done ? "bg-[#090909] text-[#eceae3]" : ""}`}>Enter ↵</span>
        </div>
        <div className="min-h-[19rem]">
          <AnimatePresence mode="wait">{done ? <Answer key={d.id} d={d} /> : null}</AnimatePresence>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-6">
          <Rail at={at} onPick={(i) => { setAt(i); setRun((r) => r + 1); }} />
          <Link href="/sign-up" className={secondary("cream")}>Start free <ArrowRight className="size-4" aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}

export const FAQ_TAKES = [FaqDissolve, FaqBoard, FaqSpotlight, FaqRace, FaqAsk] as const;
