"use client";

import { appHref } from "@/lib/app-links";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight, ArrowUp, Check } from "lucide-react";
import { useCase } from "../case-state";
import { useCalm } from "../use-calm";
import { Corners, DASHES } from "./broke-simple";
import { HoldRoom } from "../hold-room";

// "Where it broke" as a grid of cards on the dark panel, each with a small live piece of the
// product for the example run: the marked failure, Ask AI, the run in numbers, what comes back,
// and the walk from the failed step back to its cause. Each card plays when it comes into view
// once, and then holds still so it can be read.

const EASE = [0.22, 1, 0.36, 1] as const;
const two = (n: number) => String(n).padStart(2, "0");

/** True once the card is in view. Each piece plays once, then holds still so it can be read. */
function usePlay() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const calm = useCalm();
  return { ref, play: seen || calm, calm };
}

function Card({ title, text, children, className = "" }: { title: string; text: string; children: (p: { play: boolean; calm: boolean }) => ReactNode; className?: string }) {
  const { ref, play, calm } = usePlay();
  return (
    <div ref={ref} className={`group relative flex flex-col border border-[#eceae3]/12 bg-[#111110] p-5 transition-colors duration-300 hover:border-[#eceae3]/30 ${className}`}>
      <div className="flex min-h-[112px] flex-1 items-center justify-center" aria-hidden="true">
        {children({ play, calm })}
      </div>
      <h3 className="mt-4 text-lg font-medium text-[#eceae3]">{title}</h3>
      <p className="mt-1 max-w-[42ch] text-[15px] leading-6 text-[#eceae3]/60">{text}</p>
    </div>
  );
}

/** Appears in place once `play` is on, after `delay` seconds. */
function In({ play, delay = 0, children, className = "" }: { play: boolean; delay?: number; children: ReactNode; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 8 }} animate={play ? { opacity: 1, y: 0 } : undefined} transition={{ duration: 0.5, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

function Marked({ play }: { play: boolean }) {
  const c = useCase();
  const tiles = [
    { head: "Ran", body: `${two(1)}–${two(5)}`, sub: "5 steps", tone: "" },
    { head: "Failed", body: `${two(6)} ${c.steps[5].name}`, sub: c.failShort, tone: "text-[#ff4d3d]" },
    { head: "Cause", body: `${two(c.cause)} ${c.steps[c.cause - 1].name}`, sub: c.causeShort, tone: "cause" },
  ];
  return (
    <div className="grid w-full grid-cols-3 gap-2 font-mono text-[10px]">
      {tiles.map((t, i) => (
        <In key={t.head} play={play} delay={i * 0.35}>
          <p className={`mb-2 text-center uppercase tracking-[0.14em] ${t.tone === "cause" ? "text-[#f4d44d]" : "text-[#eceae3]/40"}`}>{t.head}</p>
          <div className={`flex h-[84px] flex-col justify-between p-2 ${t.tone === "cause" ? "bg-[#f4d44d] text-[#090909] shadow-[4px_4px_0_0_#eceae3]" : "border border-[#eceae3]/15 bg-[#eceae3]/[0.03]"}`}>
            <span className={`truncate ${t.tone === "cause" ? "" : t.tone || "text-[#eceae3]/80"}`}>{t.body}</span>
            <span className={`line-clamp-2 ${t.tone === "cause" ? "text-[#090909]/70" : "text-[#eceae3]/45"}`}>{t.sub}</span>
          </div>
        </In>
      ))}
    </div>
  );
}

/** Types `text` out once `play` is on. */
function useTyped(text: string, play: boolean, calm: boolean, delay: number, speed = 28) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!play || calm) return;
    let i = 0;
    let t: ReturnType<typeof setInterval>;
    const start = setTimeout(() => {
      t = setInterval(() => {
        i += 1;
        setN(i);
        if (i >= text.length) clearInterval(t);
      }, speed);
    }, delay);
    return () => (clearTimeout(start), clearInterval(t));
  }, [text, play, calm, delay, speed]);
  return calm ? text : text.slice(0, n);
}

function Ask({ play, calm }: { play: boolean; calm: boolean }) {
  const c = useCase();
  const q = `why did ${c.runId} fail?`;
  const a = c.fix.answer.split(":")[0] + ".";
  const typedQ = useTyped(q, play, calm, 200);
  const typedA = useTyped(a, play && typedQ === q, calm, 400, 18);
  return (
    <div className="w-full space-y-3 font-mono text-[11px] leading-5">
      <div className="min-h-[64px] border border-[#eceae3]/15 bg-[#eceae3]/[0.03] p-3 text-[#eceae3]/80">
        {/* The full answer holds its room while it types, so the card never grows. */}
        <HoldRoom
          as="span"
          on={1}
          items={[
            <>
              <span className="mr-2 px-1">Ask AI</span>
              {a}
            </>,
            <>
              <span className="mr-2 bg-[#f4d44d] px-1 text-[#090909]">Ask AI</span>
              {typedA}
              {typedA && typedA !== a && <span className="ml-0.5 inline-block h-3 w-1.5 translate-y-0.5 bg-[#eceae3]/70" />}
            </>,
          ]}
        />
      </div>
      <div className="flex items-center gap-3 border border-[#eceae3]/20 bg-[#090909] py-2 pl-3 pr-2">
        <span className="flex-1 truncate text-[#eceae3]/85">
          {typedQ}
          {typedQ !== q && <span className="ml-0.5 inline-block h-3 w-1.5 translate-y-0.5 bg-[#eceae3]/70 motion-safe:animate-pulse" />}
        </span>
        <span className="grid size-7 place-items-center bg-[#eceae3] text-[#090909]">
          <ArrowUp className="size-3.5" />
        </span>
      </div>
    </div>
  );
}

function Numbers({ play }: { play: boolean }) {
  const c = useCase();
  const rings = [
    { s: 112, d: 0, part: 1 },
    { s: 88, d: 0.15, part: 5 / 6 },
    { s: 64, d: 0.3, part: (c.cause - 1) / 6 },
  ];
  const chips = [
    { v: two(6), l: "failed", cls: "text-[#ff4d3d]", pos: "left-0 top-2" },
    { v: two(c.cause), l: "cause", cls: "text-[#f4d44d]", pos: "right-0 top-0" },
    { v: c.causeShort.split(" ")[0], l: c.causeShort.split(" ").slice(1).join(" ") || "result", cls: "text-[#eceae3]", pos: "right-2 bottom-0" },
  ];
  return (
    <div className="relative h-[128px] w-[230px]">
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        {rings.map((r) => (
          <svg key={r.s} width={r.s} height={r.s} viewBox={`0 0 ${r.s} ${r.s}`} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <rect x="3" y="3" width={r.s - 6} height={r.s - 6} fill="none" stroke="rgba(236,234,227,0.12)" strokeWidth="6" />
            <motion.rect x="3" y="3" width={r.s - 6} height={r.s - 6} fill="none" stroke="#f4d44d" strokeWidth="6" pathLength={1} initial={{ pathLength: 0 }} animate={play ? { pathLength: r.part } : undefined} transition={{ duration: 1.1, delay: r.d, ease: EASE }} />
          </svg>
        ))}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center">
          <p className="font-pixel text-2xl leading-none text-[#eceae3]">{two(6)}</p>
          <p className="mt-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[#eceae3]/50">steps</p>
        </div>
      </div>
      {chips.map((ch, i) => (
        <In key={ch.l} play={play} delay={0.6 + i * 0.2} className={`absolute ${ch.pos}`}>
          <div className="border border-[#eceae3]/20 bg-[#090909] px-2 py-1 text-center font-mono">
            <p className={`text-sm leading-none ${ch.cls}`}>{ch.v}</p>
            <p className="mt-1 text-[9px] uppercase tracking-[0.12em] text-[#eceae3]/45">{ch.l}</p>
          </div>
        </In>
      ))}
    </div>
  );
}

function Back({ play }: { play: boolean }) {
  const items = ["Failed step marked", "Cause found", "Fix suggested"];
  return (
    <div className="font-mono text-[13px]">
      <p className="mb-3 text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/45">Back in seconds</p>
      <ul className="space-y-3">
        {items.map((t, i) => (
          <li key={t} className="flex items-center gap-3 text-[#eceae3]/85">
            <span className="grid size-5 place-items-center border border-[#f4d44d]/60">
              <motion.span initial={{ scale: 0 }} animate={play ? { scale: 1 } : undefined} transition={{ duration: 0.3, delay: 0.3 + i * 0.4, ease: EASE }} className="grid size-full place-items-center bg-[#f4d44d] text-[#090909]">
                <Check className="size-3.5" strokeWidth={3} />
              </motion.span>
            </span>
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Walk({ play }: { play: boolean }) {
  const c = useCase();
  const idx = c.cause === 6 ? [5] : [5, ...(c.cause < 5 ? [4] : []), c.cause - 1];
  return (
    <div className="flex w-full flex-col items-stretch gap-3 font-mono text-[11px] md:flex-row md:items-center">
      {idx.map((s, i) => {
        const failed = s === 5;
        const cause = s === c.cause - 1;
        return (
          <div key={s} className="contents">
            {i > 0 && <motion.span className="mx-auto h-5 w-px origin-top bg-[#eceae3]/30 md:h-px md:w-10 md:origin-left" initial={{ scale: 0 }} animate={play ? { scale: 1 } : undefined} transition={{ duration: 0.35, delay: i * 0.6 - 0.25, ease: EASE }} />}
            <In play={play} delay={i * 0.6} className="flex-1">
              <div className={`flex items-center gap-3 px-3 py-3 ${cause ? "border border-[#f4d44d] bg-[#f4d44d]/10" : "border border-[#eceae3]/15 bg-[#eceae3]/[0.03]"}`}>
                {cause ? (
                  <span className="grid size-6 shrink-0 place-items-center bg-[#f4d44d] text-[#090909]">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                ) : (
                  <span className="text-[#eceae3]/40">{two(s + 1)}</span>
                )}
                <span className="min-w-0">
                  <span className={`block truncate ${failed && !cause ? "text-[#ff4d3d]" : "text-[#eceae3]"}`}>{c.steps[s].name}</span>
                  <span className="block truncate text-[#eceae3]/45">{failed ? c.failShort : cause ? c.causeShort : c.steps[s].note}</span>
                </span>
              </div>
            </In>
          </div>
        );
      })}
    </div>
  );
}

export function BrokeBento() {
  const c = useCase();
  return (
    <section id="break" aria-labelledby="ed-break-title" className="scroll-mt-16 px-5 py-8 md:px-10 md:py-10">
      <div className="relative mx-auto w-full max-w-[1280px] bg-[#090909] px-5 py-10 text-[#eceae3] md:px-12 md:py-10">
        <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
        <Corners />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
        <h2 id="ed-break-title" className="relative font-pixel text-[clamp(2.4rem,4.6vw,4.5rem)] leading-[0.9] tracking-[-0.06em] text-balance">
          It failed at step 6. <span className="text-[#eceae3]/45">{c.brokeLead ?? "It broke at"} {c.brokeAt}</span>
        </h2>
          <div>
            <p className="max-w-[46ch] text-[16px] leading-7 text-[#eceae3]/70">The error shows up at the end, but the cause is often earlier. Uncoil marks the first step that failed and tells you what went wrong.</p>
            <Link href={appHref("/demo/project/tracing")} className="mt-5 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
              Open a failed run <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
        <div className="relative mt-8 grid gap-3 md:grid-cols-3">
          <Card title="Marked failed" text="The run is marked failed, with the step and its error on one line.">
            {({ play }) => <Marked play={play} />}
          </Card>
          <Card title="Ask in plain words" text="Ask why it failed and get an answer about the first step that went wrong.">
            {({ play, calm }) => <Ask play={play} calm={calm} />}
          </Card>
          <Card title="The run at a glance" text="How far it got, where it failed and what the cause returned.">
            {({ play }) => <Numbers play={play} />}
          </Card>
          <Card title="What you get back" text="The failed step, its cause and a fix to try, without reading logs.">
            {({ play }) => <Back play={play} />}
          </Card>
          <Card title="Walk back to the cause" text="From the step that failed, back through the run to the step that caused it. One click opens it." className="md:col-span-2">
            {({ play }) => <Walk play={play} />}
          </Card>
        </div>
      </div>
    </section>
  );
}
