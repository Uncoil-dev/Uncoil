"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion, useInView, useMotionValue, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { DissolveCanvas, textPoints } from "../dissolve-canvas";
import { segment } from "../math";
import { useCalm } from "../use-calm";
import { CAP_STOP, KILL_STOP, LOOP_STOP } from "./spend-guard-data";
import { BODY, DUR, EASE, LABEL, WRAP } from "../ui";

const BIG = "font-pixel normal-case text-[clamp(3rem,7.4vw,7.5rem)] leading-[0.86] tracking-[-0.07em] text-balance";
const LINK = `inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`;
const INK = "bg-[#090909] text-[#eceae3]";

function More() {
  return <Link href="/product/runtime-control" className={LINK}>How Spend Guard works <ArrowRight className="size-3.5" aria-hidden="true" /></Link>;
}

/** One take; it sits on the shared paper ground, so it has no background of its own. */
function Shell({ id, children, className = "" }: { id: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={`relative overflow-hidden py-16 text-[#090909] md:py-24 ${className || "px-5 md:px-10"}`}>
      {children}
    </section>
  );
}

/** Scroll progress through a section: 0 as it enters, 1 once its top is halfway up the screen. */
function useEntry(ref: React.RefObject<HTMLElement | null>) {
  const calm = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.95", "start 0.5"] });
  const done = useMotionValue(1);
  return calm ? done : scrollYProgress;
}

function useLive(v: MotionValue<number>) {
  const [n, setN] = useState(v.get());
  useMotionValueEvent(v, "change", setN);
  return n;
}

function useTyped(text: string, start: boolean) {
  const calm = useCalm();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!start || calm) return;
    const id = setInterval(() => setN((v) => (v >= text.length ? v : v + 3)), 16);
    return () => clearInterval(id);
  }, [start, calm, text]);
  return calm ? text : text.slice(0, n);
}

function StopLine({ text, start, light }: { text: string; start: boolean; light?: boolean }) {
  const typed = useTyped(text, start);
  return (
    <p aria-label={text} className={`min-h-[3.75rem] font-mono text-[13px] leading-5 ${light ? "text-[#eceae3]/85" : "text-black/80"}`}>
      <span aria-hidden="true">{typed}{typed.length < text.length && start ? <span className="ml-0.5 inline-block h-3.5 w-2 translate-y-0.5 bg-[#f4d44d]" /> : null}</span>
    </p>
  );
}

/* ---------- 1 · The call that keeps coming back dissolves into "Stopped." ---------- */

const W1 = 640;
const H1 = 120;
const build1 = (family: string) => ({ from: textPoints("search_docs", W1, H1, family, 104), to: textPoints("Stopped.", W1, H1, family, 104) });

export function SpendDissolve() {
  const ref = useRef<HTMLDivElement>(null);
  const p = useEntry(ref);
  const tries = useTransform(p, (v) => Math.floor(segment(v, 0.05, 0.6) * 4.01));
  const morph = useTransform(p, (v) => segment(v, 0.62, 1));
  const n = useLive(tries);
  const ended = useLive(morph) >= 1;
  return (
    <Shell id="spend-1">
      <div ref={ref} className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center`}>
        <div>
          <p className={`text-black/60 ${LABEL}`}>Spend Guard · loop stop</p>
          <h2 id="spend-1" className={`mt-6 ${BIG}`}>Same call, three times. No fourth.</h2>
          <p className={`mt-8 max-w-md text-black/75 ${BODY}`}>The guard checks each step in your code before it runs. A step that keeps getting the same answer is refused, so the model never gets to try again.</p>
          <div className="mt-8"><More /></div>
        </div>
        <div>
          <ol className="grid grid-cols-4 gap-2" aria-label="Four tries of the same search">
            {[1, 2, 3, 4].map((t) => (
              <li key={t} className={`border-2 border-[#090909] px-3 py-2 font-mono text-[12px] transition-colors duration-300 ${t > n ? "text-black/30" : t === 4 ? "bg-[#f4d44d]" : INK}`}>
                <span className={`block ${LABEL}`}>Try {t}</span>{t === 4 ? "refused" : "0 results"}
              </li>
            ))}
          </ol>
          <div className="mt-8"><DissolveCanvas width={W1} height={H1} build={build1} progress={morph} label="The repeated search_docs call turns into the word Stopped." /></div>
          <div className={`mt-8 border-2 border-[#090909] p-5 shadow-[10px_10px_0_0_#090909] ${INK}`}>
            <p className={`mb-3 text-[#eceae3]/55 ${LABEL}`}>What the SDK prints · example run</p>
            <StopLine text={LOOP_STOP} start={ended} light />
          </div>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- 2 · Three rows of the same call race by; the fourth never moves ---------- */

const LOOP_TEXT = "search_docs → 0 results · ";

function Row({ label, dir, still }: { label: string; dir: 1 | -1; still?: boolean }) {
  const calm = useCalm();
  const text = LOOP_TEXT.repeat(4);
  return (
    <div className="relative flex items-center border-t-2 border-[#090909]">
      <span className={`absolute left-0 z-10 bg-[#090909] px-3 py-2 text-[#eceae3] ${LABEL}`}>{label}</span>
      <div className="overflow-hidden whitespace-nowrap py-3">
        <motion.p aria-hidden="true" className={`inline-block font-pixel text-[clamp(2.75rem,7vw,7rem)] leading-none tracking-[-0.06em] ${still ? "text-transparent opacity-40 [-webkit-text-stroke:1.5px_#090909]" : ""}`}
          animate={still || calm ? { x: "-12%" } : { x: dir === 1 ? ["-50%", "0%"] : ["0%", "-50%"] }}
          transition={still || calm ? { duration: 0 } : { duration: 14, ease: "linear", repeat: Infinity }}>
          {text}{text}
        </motion.p>
      </div>
    </div>
  );
}

export function SpendMarquee() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-100px" });
  return (
    <Shell id="spend-2" className="px-0">
      <div className={`${WRAP} px-5 md:px-10`}>
        <p className={`text-black/60 ${LABEL}`}>Spend Guard · loop stop</p>
        <h2 id="spend-2" className={`mt-6 max-w-[16ch] ${BIG}`}>Your agent would do this all night.</h2>
      </div>
      <div ref={ref} className="mt-12 border-b-2 border-[#090909]" role="img" aria-label="The same search_docs call with zero results, three times over; the fourth time it is refused.">
        <Row label="Try 1" dir={1} />
        <Row label="Try 2" dir={-1} />
        <Row label="Try 3" dir={1} />
        <div className="relative">
          <Row label="Try 4" dir={-1} still />
          <motion.p className="absolute right-5 top-1/2 -translate-y-1/2 border-2 border-[#090909] bg-[#f4d44d] px-5 py-3 font-mono text-[13px] uppercase tracking-[0.14em] shadow-[6px_6px_0_0_#090909] md:right-10"
            initial={{ opacity: 0, scale: 1.3 }} animate={seen ? { opacity: 1, scale: 1 } : {}} transition={{ delay: 0.6, duration: DUR.fast, ease: EASE }}>
            Refused before it ran
          </motion.p>
        </div>
      </div>
      <div className={`${WRAP} mt-10 grid gap-8 px-5 md:grid-cols-[1fr_1fr] md:px-10`}>
        <p className={`max-w-md text-black/75 ${BODY}`}>Spend Guard stops it on the fourth try. The check runs in your code, so it works even when the model is sure it is close.</p>
        <div><StopLine text={LOOP_STOP} start={seen} /><div className="mt-4"><More /></div></div>
      </div>
    </Shell>
  );
}

/* ---------- 3 · A fuse burns along the run's calls and goes out at the cap ---------- */

const CALL = 1.18;
const SCALE = 6;
const STOP_AT = 4 * CALL;

export function SpendFuse() {
  const ref = useRef<HTMLDivElement>(null);
  const p = useEntry(ref);
  const spent = useLive(useTransform(p, (v) => segment(v, 0.05, 0.85) * STOP_AT));
  const out = spent >= STOP_AT - 0.001;
  const x = (spent / SCALE) * 100;
  return (
    <Shell id="spend-3">
      <div ref={ref} className={WRAP}>
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-end">
          <div>
            <p className={`text-black/60 ${LABEL}`}>Spend Guard · cost cap</p>
            <h2 id="spend-3" className={`mt-6 max-w-[13ch] ${BIG}`}>It burns up to the cap. Not one call past it.</h2>
          </div>
          <div className="text-right">
            <p className={`text-black/60 ${LABEL}`}>Spent this run</p>
            <p className="font-pixel text-[clamp(4.5rem,12vw,11rem)] leading-[0.85] tracking-[-0.07em] tabular-nums">${spent.toFixed(2)}</p>
          </div>
        </div>
        <div className="relative mt-16 h-28" role="img" aria-label="Four gpt-4.1 calls at $1.18 each burn along a line; the fifth would cross the $5 cap and is refused.">
          <div className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 bg-black/25" />
          <div className="absolute left-0 top-1/2 h-3 -translate-y-1/2 bg-[#090909]" style={{ width: `${x}%` }} />
          {[1, 2, 3, 4, 5].map((c) => (
            <span key={c} className={`absolute top-0 -translate-x-1/2 whitespace-nowrap ${LABEL} ${c === 5 || spent < c * CALL - 0.01 ? "text-black/40" : ""}`} style={c === 5 ? { left: `calc(${(5 / SCALE) * 100}% + 4.5rem)` } : { left: `${((c - 0.5) * CALL / SCALE) * 100}%` }}>
              Call {c}{c === 5 ? " · refused" : ""}
            </span>
          ))}
          <div className="absolute inset-y-0 w-1 bg-[#090909]" style={{ left: `${(5 / SCALE) * 100}%` }}>
            <span className={`absolute -bottom-1 left-3 whitespace-nowrap ${LABEL}`}>Your cap · $5</span>
          </div>
          <motion.span aria-hidden="true" className="absolute top-1/2 grid -translate-x-1/2 -translate-y-1/2 grid-cols-3 gap-0.5" style={{ left: `${x}%` }}
            animate={out ? { opacity: 0, y: -40 } : { opacity: 1, y: 0 }} transition={{ duration: DUR.slow, ease: EASE }}>
            {[0, 1, 0, 1, 1, 1, 0, 1, 0].map((on, i) => <i key={i} className={`size-2 ${on ? "bg-[#f4d44d]" : ""}`} />)}
          </motion.span>
          {out ? [0, 1, 2, 3, 4].map((i) => (
            <motion.i key={i} aria-hidden="true" className="absolute size-2 bg-black/50" style={{ left: `calc(${x}% + ${(i - 2) * 6}px)`, top: "45%" }}
              initial={{ opacity: 0.8, y: 0 }} animate={{ opacity: 0, y: -50 - i * 8 }} transition={{ duration: 1.4, delay: i * 0.08, ease: EASE }} />
          )) : null}
          {[0, 1, 2, 3, 4, 6].map((d) => <span key={d} className={`absolute bottom-0 -translate-x-1/2 text-black/45 ${LABEL}`} style={{ left: `${(d / SCALE) * 100}%` }}>${d}</span>)}
        </div>
        <div className="mt-12 grid gap-8 md:grid-cols-[1fr_1fr]">
          <p className={`max-w-md text-black/75 ${BODY}`}>Before each model call, the guard sets aside what the priciest call so far cost. If that would cross your cap, the call is never sent.</p>
          <div><StopLine text={CAP_STOP} start={out} /><div className="mt-4"><More /></div></div>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- 4 · Lights out: one switch, every run of one agent goes dark ---------- */

const RUNS = [
  ["run_7f3a", "support-agent"], ["run_91e0", "refund-agent"], ["run_7f3b", "support-agent"], ["run_7f3c", "support-agent"],
  ["run_91e1", "refund-agent"], ["run_7f3d", "support-agent"], ["run_7f3e", "support-agent"],
] as const;
const SUPPORT_ORDER = RUNS.filter(([, a]) => a === "support-agent").map(([id]) => id);

export function SpendLightsOut() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-120px" });
  const [off, setOff] = useState(false);
  useEffect(() => {
    if (!seen) return;
    const id = setTimeout(() => setOff(true), calm ? 0 : 1400);
    return () => clearTimeout(id);
  }, [seen, calm]);
  return (
    <Shell id="spend-4">
      <div ref={ref} className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center`}>
        <div>
          <p className={`text-black/60 ${LABEL}`}>Spend Guard · kill switch</p>
          <h2 id="spend-4" className={`mt-6 ${BIG}`}>Lights out for one agent.</h2>
          <button type="button" onClick={() => setOff((v) => !v)} aria-pressed={off} aria-label={off ? "Turn support-agent back on" : "Stop every support-agent run"}
            className="mt-10 flex items-center gap-6 focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-[#090909]">
            <span aria-hidden="true" className="relative block h-36 w-20 border-4 border-[#090909] bg-[#eceae3] shadow-[8px_8px_0_0_#090909]">
              <span className={`absolute inset-x-2 h-14 border-4 border-[#090909] bg-[#f4d44d] transition-[top] duration-500 ease-[cubic-bezier(0.23,1,0.32,1)] ${off ? "top-[4.6rem]" : "top-2"}`} />
            </span>
            <span className="text-left">
              <span className={`block text-black/60 ${LABEL}`}>Kill switch</span>
              <span className="mt-1 block font-mono text-[15px]">{off ? "support-agent · stopped" : "support-agent · on"}</span>
            </span>
          </button>
          <p className={`mt-10 max-w-md text-black/75 ${BODY}`}>Flip it for one run, one agent or the whole project. Guarded runs check every two seconds, and a stopped agent stays stopped until you clear it.</p>
          <div className="mt-6"><More /></div>
        </div>
        <div className={`border-2 border-[#090909] shadow-[12px_12px_0_0_#090909] ${INK}`}>
          <p className={`flex justify-between border-b border-[#eceae3]/20 px-5 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Runs in progress</span><span>Example runs</span></p>
          <ul className="px-5 py-2">
            {RUNS.map(([id, agent]) => {
              const order = SUPPORT_ORDER.indexOf(id);
              const dark = off && order >= 0;
              return (
                <li key={id} className="grid grid-cols-[1fr_auto] items-center gap-4 border-b border-[#eceae3]/10 py-3 last:border-0"
                  style={{ transition: "opacity 400ms", transitionDelay: dark ? `${order * 140}ms` : "0ms", opacity: dark ? 0.28 : 1 }}>
                  <span className="font-pixel text-[clamp(1.5rem,2.6vw,2.4rem)] leading-none tracking-[-0.05em]">{id} <span className="text-[#eceae3]/50">{agent}</span></span>
                  <span className={`flex items-center gap-2 ${LABEL}`}>
                    <i className={`size-2.5 ${dark ? "outline outline-1 outline-[#eceae3]/50" : `bg-[#f4d44d] ${calm ? "" : "animate-pulse"}`}`} />{dark ? "stopped" : "running"}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-[#eceae3]/20 px-5 py-4"><StopLine text={KILL_STOP} start={off} light /></div>
        </div>
      </div>
    </Shell>
  );
}

/* ---------- 5 · A spotlight walks the real cost screen to where the cap belongs ---------- */

const STOPS = [
  { title: "A normal day", line: "What one agent costs on an ordinary day.", box: { x: 40.4, y: 10.2, w: 19.4, h: 13.2 } },
  { title: "Your worst day", line: "The tallest day of the month. Set the cap above it, not above the average.", box: { x: 81.8, y: 31.5, w: 16.3, h: 22.5 } },
  { title: "Who spends it", line: "Cap the agent with the biggest bill first.", box: { x: 50.7, y: 62.8, w: 47.9, h: 9.6 } },
] as const;

export function SpendSpotlight() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STOPS.length), 3200);
    return () => clearInterval(id);
  }, [calm, held]);
  const b = STOPS[at].box;
  return (
    <Shell id="spend-5">
      <div className={WRAP}>
        <p className={`text-black/60 ${LABEL}`}>Spend Guard · cost cap</p>
        <div className="mt-6 flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <h2 id="spend-5" className={`max-w-[12ch] ${BIG}`}>Set the cap from your own bill.</h2>
          <ol className="flex gap-2 md:w-[26rem] md:flex-col" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
            {STOPS.map((s, i) => (
              <li key={s.title}>
                <button type="button" onClick={() => setAt(i)} aria-pressed={i === at}
                  className={`w-full border-l-4 py-2 pl-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === at ? "border-[#090909]" : "border-black/15 text-black/40 hover:text-black/70"}`}>
                  <span className="block font-pixel text-[clamp(1.4rem,2vw,1.9rem)] leading-none tracking-[-0.05em]">{s.title}</span>
                  <span className={`mt-1 text-[15px] leading-6 ${i === at ? "block" : "hidden"}`}>{s.line}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
        <figure className="relative mt-12 border-2 border-[#090909] bg-[#090909] shadow-[14px_14px_0_0_#f4d44d,14px_14px_0_2px_#090909]">
          <div className="relative overflow-hidden">
            <Image src="/images/product-screens/costs-2.webp" alt="The cost dashboard for support-agent over 30 days: total cost, cost per day, a bar for each day, and spend by model and by agent." width={2000} height={1101} sizes="(min-width: 1280px) 1200px, 100vw" className="block h-auto w-full" />
            <motion.div aria-hidden="true" className="pointer-events-none absolute outline-2 outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.66)]"
              initial={false} animate={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }} />
          </div>
          <figcaption className={`flex flex-wrap justify-between gap-2 px-4 py-3 text-[#eceae3]/60 ${LABEL}`}><span>Costs · support-agent · 30 days</span><span className="font-mono text-[12px] normal-case tracking-normal text-[#eceae3]/85">guard: {"{"} maxCostUsd: 5, dryRun: true {"}"} · watch first, then enforce</span><span>Example data</span></figcaption>
        </figure>
        <div className="mt-10"><More /></div>
      </div>
    </Shell>
  );
}

export const SPEND_TAKES = [SpendDissolve, SpendMarquee, SpendFuse, SpendLightsOut, SpendSpotlight] as const;
