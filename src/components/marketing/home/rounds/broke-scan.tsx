"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import Link from "next/link";
import { motion, MotionConfig, useInView, type Variants } from "framer-motion";
import { ArrowLeft, ArrowRight, BookOpen, Check, Copy } from "lucide-react";
import { useCase } from "../case-state";
import { useCalm } from "../use-calm";

// "Where it broke" as a run you can scan: the example run's six steps as dot-matrix bars on a
// dark panel. A scan line follows the pointer, a reticle locks onto the step under it, and the
// panel reads that step out. On arrival it walks back from the failed step to the cause.

/** Where each step's bar starts and how wide it is, in percent of the run. Example data. */
const BARS = [
  { at: 0, w: 100 },
  { at: 2, w: 16 },
  { at: 19, w: 8 },
  { at: 28, w: 13 },
  { at: 42, w: 40 },
  { at: 83, w: 15 },
];

/** Square dots on a 6px grid, cut out of whatever colour sits behind. */
const DOTS: CSSProperties = {
  WebkitMaskImage: "conic-gradient(#000 25%, transparent 0)",
  maskImage: "conic-gradient(#000 25%, transparent 0)",
  WebkitMaskSize: "6px 6px",
  maskSize: "6px 6px",
};

type Kind = "ok" | "cause" | "failed";
const COLOR: Record<Kind, string> = { ok: "#eceae3", cause: "#f4d44d", failed: "#ff4d3d" };

function Panel() {
  const c = useCase();
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const [on, setOn] = useState(5);
  const [scan, setScan] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  const kind = (i: number): Kind => (i === 5 ? "failed" : i + 1 === c.cause ? "cause" : "ok");

  /** Walks the reticle back from step 6 to the cause, one step at a time. */
  const [walk, setWalk] = useState(0);
  useEffect(() => {
    if (!seen || touched || calm) return;
    let i = 5;
    const t = setInterval(() => {
      if (i <= c.cause - 1) return clearInterval(t);
      i -= 1;
      setOn(i);
    }, 900);
    return () => clearInterval(t);
  }, [seen, touched, calm, c.cause, walk]);

  const traceBack = () => {
    setTouched(false);
    setOn(5);
    setWalk((n) => n + 1);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const row = Math.floor(((e.clientY - r.top) / r.height) * 6);
    setTouched(true);
    setScan(Math.max(0, Math.min(100, x)));
    if (row >= 0 && row < 6) setOn(row);
  };

  const k = kind(on);
  const step = c.steps[on];
  const say = c.reading.find((r) => r.startsWith(`0${on + 1}`));
  const x = scan ?? BARS[on].at + BARS[on].w / 2;
  const ms = Math.round(x * 41);

  return (
    <div ref={ref} className="relative flex w-full flex-col bg-[#090909] p-6 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-8 lg:aspect-square">
      {(["left-3 top-3 border-l border-t", "right-3 top-3 border-r border-t", "bottom-3 left-3 border-b border-l", "bottom-3 right-3 border-b border-r"] as const).map((p) => (
        <span key={p} aria-hidden="true" className={`absolute size-4 border-[#eceae3]/50 ${p}`} />
      ))}
      <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/55">
        <span className="flex items-center gap-2">
          <span className="size-1.5 bg-[#f4d44d] motion-safe:animate-pulse" />
          {c.agent} · {c.runId}
        </span>
        <span className="tabular-nums">t = {(ms / 1000).toFixed(2)} s</span>
      </div>

      <div className="mt-6 grid min-h-[340px] flex-1 grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        <ol className="grid grid-rows-6 font-mono text-[11px]">
          {c.steps.map((s, i) => (
            <li key={s.name} className="flex items-center">
              <button
                type="button"
                aria-pressed={on === i}
                onClick={() => (setTouched(true), setScan(null), setOn(i))}
                onFocus={() => (setTouched(true), setScan(null), setOn(i))}
                className={`w-full truncate text-left transition-opacity duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${on === i ? "opacity-100" : "opacity-45"}`}
                style={{ color: kind(i) === "ok" ? undefined : COLOR[kind(i)] }}
              >
                0{i + 1} {s.name}
              </button>
            </li>
          ))}
        </ol>
        <div className="relative cursor-crosshair touch-none select-none" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setScan(null)} aria-hidden="true">
          <div className="absolute inset-0 bg-[#eceae3]/[0.09]" style={DOTS} />
          {BARS.map((b, i) => (
            <div key={i} className="absolute flex h-[calc(100%/6)] items-center" style={{ top: `${(i * 100) / 6}%`, left: `${b.at}%`, width: `${b.w}%` }}>
              <div className="h-[22px] w-full transition-opacity duration-200" style={{ ...DOTS, background: COLOR[kind(i)], opacity: on === i ? 1 : kind(i) === "ok" ? 0.35 : 0.7 }} />
            </div>
          ))}
          <motion.div className="absolute inset-y-0 w-px border-l border-dashed border-[#eceae3]/60" animate={{ left: `${x}%` }} transition={{ duration: scan === null ? 0.5 : 0, ease: [0.22, 1, 0.36, 1] }} />
          <motion.div
            className="absolute h-[38px] -translate-y-1/2"
            style={{ outline: `1px solid ${COLOR[k]}`, outlineOffset: 4 }}
            animate={{ top: `${((on + 0.5) * 100) / 6}%`, left: `${BARS[on].at}%`, width: `${BARS[on].w}%` }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-4 border-t border-dashed border-[#eceae3]/25 pt-5 sm:flex-row sm:items-end sm:justify-between">
        <div aria-live="polite" className="min-h-[3.25rem] font-mono text-[12px] leading-relaxed">
          <p className="uppercase tracking-[0.12em]" style={{ color: COLOR[k] }}>
            Step 0{on + 1} · {step.name} {k === "failed" ? "· failed" : k === "cause" ? "· the cause" : ""}
          </p>
          <p className="mt-1 text-[#eceae3]/70">{say ? say.slice(5) : step.note}</p>
        </div>
        <button type="button" onClick={traceBack} className="inline-flex shrink-0 items-center gap-2 self-start border border-[#eceae3]/60 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] sm:self-auto">
          <ArrowLeft aria-hidden="true" className="size-3.5" /> Trace back
        </button>
      </div>
    </div>
  );
}

const list: Variants = { hidden: {}, visible: { transition: { staggerChildren: 0.09, delayChildren: 0.05 } } };
const item: Variants = { hidden: { opacity: 0, y: 14 }, visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } } };

export function BrokeScan() {
  const c = useCase();
  const [copied, setCopied] = useState(false);
  const cause = c.steps[c.cause - 1];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`FAILED 06 ${c.steps[5].name} · ${c.failShort} ← cause 0${c.cause} ${cause.name} · ${c.causeShort}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard is not available here; the line stays on screen.
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <section id="break" aria-labelledby="ed-break-title" className="scroll-mt-16 px-5 py-24 md:px-10 md:py-32">
        <div className="mx-auto grid w-full max-w-[1280px] grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <motion.div className="order-2 lg:order-1 lg:col-span-6" variants={list} initial="hidden" whileInView="visible" viewport={{ once: true, amount: 0.3 }}>
            <motion.h2 variants={item} id="ed-break-title" className="font-pixel text-[clamp(2.6rem,5vw,4.75rem)] leading-[0.9] tracking-[-0.06em] text-balance text-[#090909]">
              It failed at step 6. <span className="text-[#090909]/40">{c.brokeLead ?? "It broke at"} {c.brokeAt}</span>
            </motion.h2>
            <motion.p variants={item} className="mt-6 max-w-xl text-lg leading-8 text-[#090909]/75">
              The error shows up at the end, but the cause is often earlier. Uncoil marks the first step that failed and tells you what went wrong in plain words.
            </motion.p>
            <motion.div variants={item} className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link href="/demo/project/tracing" className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-[#090909] bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                Open a failed run <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link href="/docs" className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-[#090909] px-6 text-[15px] text-[#090909] transition-colors hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                <BookOpen aria-hidden="true" className="size-4" /> Read the docs
              </Link>
            </motion.div>
            <motion.div variants={item} className="mt-8 flex w-full max-w-xl items-start gap-3 border-2 border-[#090909] bg-[#eceae3] py-2.5 pl-3.5 pr-2 font-mono text-[12.5px] leading-relaxed">
              <code className="min-w-0 flex-1 break-words">
                <span className="font-semibold text-[#ff4d3d]">FAILED </span>
                <span className="text-[#090909]/85">06 {c.steps[5].name} · {c.failShort}</span>
                <span className="text-[#090909]/45"> ← cause </span>
                <span className="bg-[#f4d44d] px-1 text-[#090909]">0{c.cause} {cause.name} · {c.causeShort}</span>
              </code>
              <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy the failure line"} className="shrink-0 p-1.5 text-[#090909]/60 transition-colors hover:bg-[#090909]/5 hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-[#090909]">
                {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
              </button>
            </motion.div>
          </motion.div>
          <motion.div className="order-1 lg:order-2 lg:col-span-6" initial={{ opacity: 0, scale: 0.97 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}>
            <div className="mx-auto w-full max-w-[580px]">
              <Panel />
            </div>
          </motion.div>
        </div>
      </section>
    </MotionConfig>
  );
}
