"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { useCase } from "./case-state";
import { CopyPromptButton } from "./copy-prompt";
import { MAIL } from "./founder";
import { BODY, LABEL, primary, secondary } from "./ui";
import { INK_GRID, InkMarks } from "./paper";
import { useCalm } from "./use-calm";
import { FOUND, beatMs, clockAt, two } from "./closing-run";

// The closing scene replays the page's story in one strip: a run records step by step, step 06
// fails, and a yellow line runs back to the step that caused it. It plays once, by itself, when it
// comes into view; then the one thing left to do is start.

function usePhase() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || started) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setStarted(true), { threshold: 0.45 });
    io.observe(el);
    return () => io.disconnect();
  }, [started]);

  useEffect(() => {
    if (!started || phase >= FOUND) return;
    const t = setTimeout(() => setPhase((p) => (calm ? FOUND : p + 1)), calm ? 0 : beatMs(phase));
    return () => clearTimeout(t);
  }, [started, phase, calm]);

  return { ref, phase };
}

export function Closing() {
  const c = useCase();
  const { ref, phase } = usePhase();
  const self = c.cause === 6;
  const cause = c.steps[c.cause - 1];
  const found = phase >= FOUND;
  // The trace line runs from step 06 back to the cause, under the row of steps.
  const from = ((5 + 0.5) / 6) * 100;
  const to = ((c.cause - 1 + 0.5) / 6) * 100;

  return (
    <section id="close" data-doc-grid="" style={INK_GRID} className="relative isolate overflow-hidden px-5 pb-14 pt-14 text-[#eceae3] md:px-10 md:pb-20 md:pt-20" aria-labelledby="close-title">
      {/* The light sheets' drafting grid, grain and marks, drawn in cream; the footer below shares them. */}
      <InkMarks marks="close" />
      <div className="relative z-10 mx-auto flex max-w-[1200px] flex-col items-center text-center">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Your next failed run</p>
        <h2 id="close-title" className="mt-5 font-pixel text-[clamp(2.8rem,7vw,6.5rem)] leading-[0.88] tracking-[-0.07em]">
          It breaks at 2 a.m.
          <span className="block text-[#eceae3]/40">You know why by 2:01.</span>
        </h2>
      </div>

      {/* The run, step by step. */}
      <div ref={ref} className="relative z-10 mx-auto mt-12 w-full max-w-[1200px] md:mt-16">
        <div className="flex items-baseline justify-between gap-4 border-b border-[#eceae3]/15 pb-3">
          <span className={`text-[#eceae3]/55 ${LABEL}`}>Run · {c.steps[0].name}</span>
          <span aria-hidden="true" className={`flex items-baseline gap-3 transition-colors duration-300 ${found ? "text-[#f4d44d]" : "text-[#eceae3]/75"}`}>
            <span className="font-pixel text-[clamp(1.4rem,2.4vw,2rem)] tabular-nums leading-none tracking-[-0.04em]">{clockAt(phase)}</span>
            <span className={`hidden sm:inline ${LABEL}`}>{found ? "cause found" : phase >= 7 ? "failed" : "recording"}</span>
          </span>
        </div>

        <ol className="relative mt-5 grid grid-cols-3 gap-2 md:grid-cols-6 md:gap-3">
          {c.steps.map((s, i) => {
            const n = i + 1;
            const on = phase >= n;
            const failed = n === 6 && phase >= 7;
            const isCause = n === c.cause && found;
            const tone = isCause
              ? "-translate-y-1 border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]"
              : failed
                ? "border-[#eceae3] bg-[repeating-linear-gradient(135deg,rgba(236,234,227,0.14)_0_6px,transparent_6px_12px)] text-[#eceae3]"
                : on
                  ? "border-[#eceae3]/45 bg-[#090909] text-[#eceae3]"
                  : "border-dashed border-[#eceae3]/15 bg-transparent text-[#eceae3]/25";
            return (
              <li key={n} className={`flex min-h-[132px] flex-col justify-between border-2 p-3 text-left transition-[background-color,border-color,color,transform,box-shadow] duration-300 md:p-4 ${tone}`}>
                <span className="flex items-start justify-between gap-2">
                  <span className="font-pixel text-[clamp(1.6rem,2.6vw,2.25rem)] leading-none tracking-[-0.05em]">{two(n)}</span>
                  {(failed || isCause) && (
                    <span className={`px-1.5 py-0.5 ${LABEL} ${isCause ? "bg-[#090909] text-[#f4d44d]" : "bg-[#eceae3] text-[#090909]"}`}>{isCause ? "Cause" : "Failed"}</span>
                  )}
                </span>
                <span className="min-w-0">
                  <span className="block break-words font-mono text-[12px] md:truncate md:text-[13px]">{s.name}</span>
                  <span className={`mt-1 block truncate font-mono text-[11px] ${isCause ? "text-[#090909]/70" : "opacity-60"}`}>{on ? s.note : "…"}</span>
                </span>
              </li>
            );
          })}
        </ol>

        {/* The trace back from the failure to its cause, on wide screens where the steps sit in one row. */}
        {!self && (
          <div aria-hidden="true" className="relative mt-3 hidden h-3 md:block">
            <span
              className="absolute top-1/2 h-[3px] -translate-y-1/2 bg-[#f4d44d] transition-[width] duration-700 ease-[cubic-bezier(0.23,1,0.32,1)]"
              style={{ right: `${100 - from}%`, width: phase >= 8 ? `${from - to}%` : "0%" }}
            />
            <span className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 bg-[#eceae3] transition-opacity ${phase >= 7 ? "opacity-100" : "opacity-0"}`} style={{ left: `${from}%` }} />
            <span className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 bg-[#f4d44d] transition-opacity delay-500 ${phase >= 8 ? "opacity-100" : "opacity-0"}`} style={{ left: `${to}%` }} />
          </div>
        )}

        {/* What the scene found. The line keeps its room from the start, so nothing below moves. */}
        <p aria-live="polite" className={`mx-auto mt-6 max-w-[760px] text-center font-pixel text-[clamp(1.4rem,2.4vw,2rem)] leading-tight tracking-[-0.05em] text-balance transition-opacity duration-500 ${found ? "opacity-100" : "opacity-0"}`}>
          {self ? `Step 06 caused itself: ${c.failShort}.` : `The cause: step ${two(c.cause)}, ${cause.name}, ${c.causeShort}.`}
        </p>
      </div>

      <div className="relative z-10 mx-auto mt-12 flex max-w-[760px] flex-col items-center text-center md:mt-14">
        <p className={`text-[#eceae3]/75 ${BODY}`}>Uncoil does that on every run of your own agent. Free to start, no card needed.</p>
        <div className="mt-7 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap sm:justify-center">
          <Link href={appHref("/sign-up")} className={primary("ink")}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton wide label="Copy the setup prompt" className={secondary("ink")} />
        </div>
        {/* While there are no customers yet, the founder sets it up with you: the fastest real start. */}
        <a
          href={`mailto:${MAIL}?subject=${encodeURIComponent("Set up Uncoil with me")}`}
          className="mt-6 text-[15px] text-[#eceae3]/70 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d]"
        >
          Rather have help? Email me and I&apos;ll set it up with you.
        </a>
      </div>
    </section>
  );
}
