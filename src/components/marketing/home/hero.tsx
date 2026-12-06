"use client";

import { appHref } from "@/lib/app-links";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { UncoilMark } from "@/components/brand/uncoil-mark";
import { CopyPromptButton } from "./copy-prompt";
import { useCase } from "./case-state";
import { heroTrace, type TraceRow } from "./cases";
import { EASE, primary } from "./ui";
import { useCalm } from "./use-calm";

// The homepage hero: a big plain headline, one short example run beside it that ends on the
// cause in yellow and the failed step in red, and the real demo dashboard underneath. On touch
// screens the dashboard frame does not take the finger, so the page still scrolls; a tap opens
// the demo full screen instead.

const TABS = [
  ["Traces", "/demo/project/tracing"],
  ["Costs", "/demo/project/costs"],
  ["Overview", "/demo/project"],
] as const;

const COARSE = "(pointer: coarse)";
function useCoarse() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(COARSE);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(COARSE).matches,
    () => false,
  );
}

/** The live demo dashboard, framed, with tabs for three of its pages. */
function LiveDashboard() {
  const coarse = useCoarse();
  const [tab, setTab] = useState(0);
  const src = appHref(TABS[tab][1]);
  return (
    <div className="border-2 border-[#eceae3]/20 bg-[#0c0c0b] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)]">
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#eceae3]/15 pr-3">
        <div role="tablist" aria-label="Demo page" className="flex">
          <span className="flex items-center border-r-2 border-[#eceae3]/15 px-4" aria-hidden="true"><UncoilMark className="h-3" /></span>
          {TABS.map(([name], i) => (
            <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`relative min-h-11 px-3 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#f4d44d] sm:px-4 ${i === tab ? "text-[#eceae3]" : "text-[#eceae3]/50 hover:text-[#eceae3]"}`}>
              {name}
              {i === tab && <span className="absolute inset-x-3 -bottom-[2px] h-[2px] bg-[#f4d44d]" />}
            </button>
          ))}
        </div>
        <a href={src} className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/60 hover:text-[#f4d44d] sm:inline-flex">
          <span className="size-1.5 animate-pulse bg-[#f4d44d]" />Live demo, click around <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </a>
      </div>
      <div className="relative">
        <iframe key={src} src={src} title="Uncoil live demo dashboard" loading="lazy" tabIndex={coarse ? -1 : 0} className={`block h-[60svh] w-full md:h-[min(80svh,780px)] bg-[#090909] ${coarse ? "pointer-events-none" : ""}`} />
        {coarse && (
          <a href={src} className="absolute inset-0 flex items-end justify-center bg-gradient-to-t from-[#090909] via-transparent pb-8">
            <span className="border-2 border-[#eceae3] bg-[#090909] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]">Tap to open the live demo</span>
          </a>
        )}
      </div>
    </div>
  );
}

const DOT = { ok: "bg-[#eceae3]/35", cause: "bg-[#f4d44d]", fail: "bg-[#ff4d3d]" } as const;
const TAG = { cause: "Cause", fail: "Failed" } as const;

/**
 * One example run as a short trace: the steps in order on one line, the cause in yellow and the
 * failed step in red. The rows arrive once, top to bottom, then stay put. On phones only the
 * cause and the failure show, so the answer is visible without the rest.
 */
function HeroTrace({ rows, calm }: { rows: readonly TraceRow[]; calm: boolean }) {
  return (
    <figure className="w-full max-w-[26rem]" aria-label="Example run: the step that caused the failure and the step that failed">
      <figcaption className="mb-2 lg:mb-4 font-mono text-[10px] uppercase tracking-[0.16em] text-[#eceae3]/50">Example run</figcaption>
      <ol className="relative">
        <motion.span
          aria-hidden="true"
          className="absolute bottom-6 left-[5px] top-6 w-[2px] origin-top bg-[#eceae3]/15"
          initial={calm ? false : { scaleY: 0 }}
          animate={{ scaleY: 1 }}
          transition={{ duration: 2.6, delay: 0.7, ease: "linear" }}
        />
        {rows.map((r, i) => (
          <motion.li
            key={`${r.name}-${i}`}
            className={`relative items-start gap-4 py-2.5 lg:py-3 ${r.kind === "ok" ? "hidden lg:flex" : "flex"}`}
            initial={calm ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.7 + i * 0.85, ease: EASE }}
          >
            <span className={`relative mt-1.5 size-3 shrink-0 ${DOT[r.kind]}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className={`block font-mono text-[13px] ${r.kind === "ok" ? "text-[#eceae3]/70" : "text-[#eceae3]"}`}>{r.name}</span>
              <span className={`mt-1 block text-sm leading-5 ${r.kind === "cause" ? "text-[#f4d44d]" : r.kind === "fail" ? "text-[#ff4d3d]" : "text-[#eceae3]/45"}`}>{r.note}</span>
              {r.cause && <span className="mt-1 block text-sm leading-5 text-[#f4d44d]">Cause: {r.cause}</span>}
            </span>
            {r.kind !== "ok" && (
              <span className={`shrink-0 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#090909] ${r.kind === "cause" ? "bg-[#f4d44d]" : "bg-[#ff4d3d]"}`}>{TAG[r.kind]}</span>
            )}
          </motion.li>
        ))}
      </ol>
    </figure>
  );
}

export function Hero() {
  const calm = useCalm();
  const story = useCase();
  const fade = (d: number) => (calm ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease: EASE } });

  return (
    <section className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]" aria-labelledby="hero-title">
      <div className="relative mx-auto grid w-full max-w-[1360px] gap-8 px-5 pt-10 md:px-10 md:pt-24 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-end lg:gap-16">
        <div>
          <motion.h1 {...fade(0.05)} id="hero-title" className="max-w-[12ch] font-pixel text-[clamp(3rem,7vw,7rem)] normal-case leading-[0.88] tracking-[-0.07em]">
            See the step that broke<span className="text-[#f4d44d]">.</span>
          </motion.h1>
          <motion.p {...fade(0.18)} className="mt-6 max-w-[34rem] text-base leading-7 text-[#eceae3]/70 md:text-lg md:leading-8">
            Uncoil records every step your AI agent takes, then points at the one that caused the failure, what it cost, and how to fix it.
          </motion.p>
          <motion.div {...fade(0.28)} className="mt-8 flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:gap-4">
            <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("ink")}`}>
              Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <CopyPromptButton label="Or copy the setup prompt" className="inline-flex min-h-11 items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/55 underline decoration-[#eceae3]/25 underline-offset-4 transition-colors hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-[#eceae3] sm:px-2 sm:text-[11px] sm:text-[#eceae3]/75" />
          </motion.div>
        </div>
        <HeroTrace key={story.id} rows={heroTrace(story)} calm={calm} />
      </div>
      <motion.div
        initial={calm ? false : { opacity: 0, y: 60 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1.1, delay: 0.45, ease: EASE }}
        className="relative mx-auto mt-14 w-full max-w-[1360px] px-5 md:px-10"
      >
        <LiveDashboard />
      </motion.div>
    </section>
  );
}
