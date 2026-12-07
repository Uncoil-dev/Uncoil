"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useInView, useMotionValue, useMotionValueEvent, type MotionValue } from "framer-motion";
import { RotateCcw } from "lucide-react";
import { ErrorGroupsPanel, type ErrorGroup } from "@/components/dashboard/tracing/error-groups";
import { DissolveCanvas, textPoints } from "../../dissolve-canvas";
import { Eyebrow } from "../../eyebrow";
import { ease, hash } from "../../math";
import { useCalm } from "../../use-calm";
import { BODY, EASE, H2, LABEL, WRAP } from "../../ui";
import { GROUPS } from "./data";
import { Frame, Panel, RowCrop, rowBox } from "./parts";

const EXAMPLE = "Example answer. Ask AI writes one for your own run.";
const TOTAL = GROUPS.reduce((n, g) => n + g.runs, 0);
const PLAIN = ["Search drops out", "Order not found", "Big model rate-limited", "Small model rate-limited"] as const;
const FIX = ["Retry once", "Ask which", "Slow down", "Queue it"] as const;
const SHELL = "text-[#090909] px-5 py-20 md:px-10 md:py-28";

/** Plays a 0..1 value once the element is in view; `replay` runs it again. Reduced motion jumps to the end. */
function usePlay(seconds: number) {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-25%" });
  const t = useMotionValue(0);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (calm) { t.set(1); return; }
    if (!seen) return;
    t.set(0);
    const c = animate(t, 1, { duration: seconds, ease: "linear" });
    return () => c.stop();
  }, [calm, seen, run, seconds, t]);
  return { ref, t, replay: () => setRun((n) => n + 1) };
}

/** A motion value as React state, rounded so a playthrough re-renders about 200 times. */
function useValue(t: MotionValue<number>) {
  const [v, setV] = useState(t.get());
  useMotionValueEvent(t, "change", (x) => setV(Math.round(x * 200) / 200));
  return v;
}

function Replay({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} className={`inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 ${LABEL}`}><RotateCcw className="size-3.5" aria-hidden="true" />Play again</button>;
}

/** 1 · Avalanche: a storm of single error lines falls into four giant counters, one per group. */
export function TakeAvalanche() {
  const { ref, t, replay } = usePlay(3.2);
  const p = useValue(t);
  const lines = useMemo(() => Array.from({ length: 140 }, (_, i) => {
    const r = hash(i, 3) * TOTAL;
    const g = r < 480 ? 0 : r < 659 ? 1 : r < 826 ? 2 : 3;
    return { g, x: hash(i, 7) * 92, y: hash(i, 11) * 100, rot: (hash(i, 13) - 0.5) * 14, d: hash(i, 17) * 0.35, text: `${GROUPS[g].type} ${GROUPS[g].tool}` };
  }), []);
  return (
    <section className={SHELL} aria-labelledby="eg1-title">
      <div ref={ref} className={WRAP}>
        <Eyebrow n="1" on="cream">Error groups</Eyebrow>
        <h2 id="eg1-title" className="mt-10 font-pixel text-[clamp(3rem,9vw,9.5rem)] leading-[0.86] tracking-[-0.07em]">
          {TOTAL} errors.<br /><span className="transition-opacity duration-700" style={{ opacity: p > 0.55 ? 1 : 0.12 }}>Four problems.</span>
        </h2>
        <div className="relative mt-10 h-[40rem] md:h-[28rem]">
          {lines.map((l, i) => {
            const k = ease((p - l.d) / 0.6);
            const tx = 12.5 + l.g * 25;
            return (
              <span key={i} aria-hidden="true" className="absolute whitespace-nowrap font-mono text-[13px] text-[#c43b2e] will-change-transform"
                style={{ left: `${l.x + (tx - l.x) * k}%`, top: `${l.y * 0.62 + (44 - l.y * 0.62) * k}%`, transform: `translateX(-${k * 50}%) rotate(${l.rot * (1 - k)}deg) scale(${1 - 0.6 * k})`, opacity: k >= 1 ? 0 : 1 - k * 0.5 }}>
                ✕ {l.text}
              </span>
            );
          })}
          <ol className="absolute inset-x-0 bottom-0 grid grid-cols-2 gap-6 md:grid-cols-4">
            {GROUPS.map((g, i) => {
              const k = ease((p - 0.3 - i * 0.06) / 0.5);
              return (
                <li key={g.tool} style={{ opacity: Math.min(1, k * 1.6) }}>
                  <p className="font-pixel text-[clamp(3.5rem,8vw,8rem)] leading-none tracking-[-0.06em] tabular-nums">{Math.round(g.runs * k)}</p>
                  <p className="mt-2 text-xl font-medium">{PLAIN[i]}</p>
                  <p className={`mt-1 text-black/55 ${LABEL}`}>{g.tool} · {g.type}</p>
                  <div className="mt-4 border-2 border-[#090909] bg-[#090909]"><RowCrop i={i} alt={`${g.tool} ${g.type} in the Error groups panel.`} /></div>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="mt-8 flex items-center justify-between"><p className={`text-black/55 ${LABEL}`}>Demo project · example data</p><Replay onClick={replay} /></div>
      </div>
    </section>
  );
}

const DW = 320;
const DH = 64;

/** 2 · The error becomes the fix: each group's error name dissolves into the fix, pixel by pixel. */
export function TakeDissolve() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const t = useMotionValue(0);
  const g = GROUPS[at];
  const build = useMemo(() => (family: string) => ({ from: textPoints(GROUPS[at].type, DW, DH, family, 44), to: textPoints(FIX[at], DW, DH, family, 44) }), [at]);
  useEffect(() => {
    if (calm) { t.set(1); return; }
    t.set(0);
    const c = animate(t, [0, 0, 1, 1], { duration: 4.6, times: [0, 0.18, 0.7, 1], ease: "linear" });
    const id = setTimeout(() => setAt((n) => (n + 1) % GROUPS.length), 5200);
    return () => { c.stop(); clearTimeout(id); };
  }, [at, calm, t]);
  return (
    <section className={SHELL} aria-labelledby="eg2-title">
      <div className={WRAP}>
        <Eyebrow n="2" on="cream">Error groups</Eyebrow>
        <div className="mt-10 grid gap-8 md:grid-cols-[minmax(0,1fr)_22rem] md:items-end">
          <h2 id="eg2-title" className={`max-w-[14ch] ${H2}`}>Every error comes with its way out.</h2>
          <p className={`text-black/70 ${BODY}`}>Uncoil groups the same failure and names it. Suggest a fix tells you what to change.</p>
        </div>
        <div className="mt-14 border-y-2 border-[#090909] py-6">
          <p className={`flex justify-between ${LABEL}`}><span>{g.tool} · {g.runs} runs</span><span>{at + 1} of {GROUPS.length}</span></p>
          <DissolveCanvas key={at} width={DW} height={DH} build={build} progress={t} className="mt-2" label={`${g.type} turns into the fix: ${FIX[at]}.`} />
        </div>
        <div className="mt-8 grid items-start gap-8 md:grid-cols-2">
          <Frame title="The group, in Uncoil"><RowCrop i={at} alt={`${g.tool} ${g.type} in the Error groups panel.`} /></Frame>
          <motion.div key={at} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: calm ? 0 : 1.4, duration: 0.5, ease: EASE }}>
            <p className={LABEL}>Suggested fix</p>
            <p className="mt-3 text-2xl leading-9 md:text-[1.7rem] md:leading-10">{g.fix}</p>
            <p className={`mt-4 text-black/50 ${LABEL}`}>{EXAMPLE}</p>
          </motion.div>
        </div>
        <div className="mt-8 flex gap-2">
          {GROUPS.map((x, i) => <button key={x.tool} type="button" aria-label={`Show ${x.tool}`} aria-pressed={i === at} onClick={() => setAt(i)} className={`h-2 w-10 border border-[#090909] ${i === at ? "bg-[#090909]" : ""}`} />)}
        </div>
      </div>
    </section>
  );
}

/** 3 · Spotlight: the real panel goes dark, a light walks row to row, and each row's count and plain name fill the left. */
export function TakeSpotlight() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (calm) return;
    const id = setInterval(() => setAt((n) => (n + 1) % GROUPS.length), 3200);
    return () => clearInterval(id);
  }, [calm]);
  const b = rowBox(at);
  const g = GROUPS[at];
  return (
    <section className={SHELL} aria-labelledby="eg3-title">
      <div className={WRAP}>
        <Eyebrow n="3" on="cream">Error groups</Eyebrow>
        <h2 id="eg3-title" className={`mt-10 max-w-[16ch] ${H2}`}>A thousand red lines. Read four.</h2>
        <div className="mt-14 grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="min-h-[22rem]" aria-live="polite">
            <motion.p key={`n${at}`} className="font-pixel text-[clamp(6rem,14vw,13rem)] leading-[0.8] tracking-[-0.07em] tabular-nums" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>{g.runs}</motion.p>
            <motion.p key={`p${at}`} className="mt-6 text-3xl font-medium md:text-4xl" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15, duration: 0.4 }}>{PLAIN[at]}</motion.p>
            <motion.p key={`c${at}`} className={`mt-3 max-w-md text-black/70 ${BODY}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3, duration: 0.4 }}>{g.cause}</motion.p>
          </div>
          <Frame title="Tracing · Error groups">
            <Panel sizes="(min-width: 1280px) 900px, 100vw" />
            <motion.div aria-hidden="true" className="pointer-events-none absolute inset-x-0 outline-[3px] -outline-offset-[3px] outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.66)]"
              initial={false} animate={{ top: `${b.top}%`, height: `${b.height}%` }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }} />
          </Frame>
        </div>
      </div>
    </section>
  );
}

const QUESTION = "What is the likely cause, and what should I change to fix it?";

/** 4 · The question, huge: Suggest a fix's real question types itself across the screen, then the answer. */
export function TakeQuestion() {
  const { ref, t, replay } = usePlay(7);
  const p = useValue(t);
  const g = GROUPS[1];
  const answer = `${g.cause} ${g.fix}`;
  const q = QUESTION.slice(0, Math.round(QUESTION.length * Math.min(1, p / 0.45)));
  const a = answer.slice(0, Math.round(answer.length * Math.max(0, Math.min(1, (p - 0.5) / 0.45))));
  return (
    <section className={SHELL} aria-labelledby="eg4-title">
      <div ref={ref} className={WRAP}>
        <Eyebrow n="4" on="cream">Error groups</Eyebrow>
        <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
          <div>
            <p className={`text-black/55 ${LABEL}`}>Press Suggest a fix on a group, and Uncoil asks</p>
            <h2 id="eg4-title" className="sr-only">Suggest a fix asks the question for you</h2>
            <p aria-label={QUESTION} className="mt-4 min-h-[3lh] text-[clamp(2.2rem,4.6vw,4.4rem)] font-medium leading-[1.02] tracking-[-0.035em]">
              <span aria-hidden="true">{q}{p < 0.47 ? <span className="ml-1 inline-block h-[0.8em] w-[0.42em] translate-y-[0.08em] bg-[#f4d44d]" /> : null}</span>
            </p>
          </div>
          <Frame title="lookup_order · 179 runs"><RowCrop i={1} alt="lookup_order ValidationError, 179 traces, with its Suggest a fix button." /></Frame>
        </div>
        <div className="mt-12 grid gap-6 border-t-2 border-[#090909] pt-8 md:grid-cols-[12rem_minmax(0,1fr)]">
          <p className={LABEL}>Ask AI answers</p>
          <div>
            <p aria-label={answer} className="min-h-[3lh] font-pixel text-[clamp(1.9rem,3.4vw,3.1rem)] leading-[0.98] tracking-[-0.05em]"><span aria-hidden="true">{a}</span></p>
            <div className="mt-6 flex items-center justify-between"><p className={`text-black/50 ${LABEL}`}>{EXAMPLE}</p><Replay onClick={replay} /></div>
          </div>
        </div>
      </div>
    </section>
  );
}

const DAY = 86_400_000;
const CLOCK = Date.UTC(2026, 11, 14, 9);

/** 5 · Came back: resolve a group in the real panel, days roll by, the error returns and the group comes back tagged. */
export function TakeCameBack() {
  const { ref, t, replay } = usePlay(6.5);
  const p = useValue(t);
  const resolved = p > 0.2;
  const back = p > 0.78;
  const day = Math.min(7, Math.max(0, Math.floor((p - 0.3) / 0.06)));
  const g = GROUPS[1];
  const group: ErrorGroup = { id: "lookup", tool: g.tool, errorType: g.type, message: g.message, sample: g.message, count: back ? 180 : 179, traces: back ? 180 : 179,
    firstSeen: new Date(CLOCK - 40 * DAY).toISOString(), lastSeen: new Date(back ? CLOCK - 60_000 : CLOCK - 8 * DAY).toISOString(), resolved: resolved && !back, cameBack: back };
  const word = back ? "Came back." : resolved ? "Resolved." : "Fix it.";
  return (
    <section className={SHELL} aria-labelledby="eg5-title">
      <div ref={ref} className={WRAP}>
        <Eyebrow n="5" on="cream">Error groups</Eyebrow>
        <h2 id="eg5-title" className="sr-only">Resolved groups come back tagged if they fail again</h2>
        <div className="mt-10 flex flex-wrap items-end justify-between gap-6">
          <motion.p key={word} aria-hidden="true" initial={{ scale: 1.25, opacity: 0, rotate: -3 }} animate={{ scale: 1, opacity: 1, rotate: back ? -2 : 0 }} transition={{ type: "spring", stiffness: 420, damping: 22 }}
            className={`origin-left font-pixel text-[clamp(4rem,12vw,12rem)] leading-[0.82] tracking-[-0.07em] ${back ? "bg-[#f4d44d] px-4 outline-2 outline-[#090909]" : ""}`}>{word}</motion.p>
          <div className="text-right">
            <p className={`text-black/55 ${LABEL}`}>Days since you shipped the fix</p>
            <p className="font-pixel text-[clamp(3rem,6vw,5.5rem)] leading-none tabular-nums">{resolved ? day : 0}</p>
          </div>
        </div>
        <p className={`mt-6 max-w-xl text-black/70 ${BODY}`}>Resolve a group when you ship the fix. If the same error shows up again, the group comes back with a tag, so a fix that didn&apos;t hold can&apos;t hide.</p>
        <div className="mt-10 overflow-hidden border-2 border-[#090909] bg-[#0B0D10] p-2 shadow-[10px_10px_0_0_#090909] [&_section]:mx-0 [&_section]:mt-0">
          <ErrorGroupsPanel data={{ total: 1, groups: [group] }} open loading={false} clock={CLOCK} showResolved onToggle={() => {}} onSelect={() => {}} onResolve={() => {}} />
        </div>
        <div className="mt-6 flex items-center justify-between"><p className={`text-black/55 ${LABEL}`}>The real Error groups panel · example data</p><Replay onClick={replay} /></div>
      </div>
    </section>
  );
}

export const TAKES = [TakeAvalanche, TakeDissolve, TakeSpotlight, TakeQuestion, TakeCameBack] as const;
