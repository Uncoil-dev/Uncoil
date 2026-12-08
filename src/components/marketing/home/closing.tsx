"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { CopyPromptButton } from "./copy-prompt";
import { BODY, LABEL, primary, secondary } from "./ui";
import { useCalm } from "./use-calm";

// The closing scene: one big centered line and the two ways to start, over a field of square
// cells that dissolves upward like the logo's bars, dense at the bottom and scattering toward the
// words. Cells flicker on and off like spans being recorded, under a low yellow glow, and now and
// then one cell turns yellow: the step that caused it.

/** The faint scanlines on the closing panel; the seam above it draws them too. */
export const SCANLINES = { backgroundImage: "repeating-linear-gradient(0deg, rgba(236,234,227,0.035) 0 1px, transparent 1px 6px)" } as const;

const COLS = 24;
const ROWS = 7;

/** A small seeded random, so the server and the first client paint draw the same field. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

/** How likely a cell is lit: the logo's dissolve, dense at the bottom and centre, thinning up and out. */
function chance(i: number) {
  const r = Math.floor(i / COLS);
  const c = i % COLS;
  const up = (r + 1) / ROWS;
  const mid = 1 - Math.abs(c - (COLS - 1) / 2) / (COLS / 2);
  return up * up * (0.35 + 0.5 * mid);
}

/** Each cell's brightness from 0 (dark) to 3, plus the one yellow cause cell, if any. */
function field(rand: () => number) {
  return Array.from({ length: COLS * ROWS }, (_, i) => (rand() < chance(i) ? 1 + Math.floor(rand() * 3) : 0));
}

const SHADE = ["transparent", "rgba(236,234,227,0.05)", "rgba(236,234,227,0.11)", "rgba(236,234,227,0.2)"] as const;

export function Closing() {
  const calm = useCalm();
  const [cells, setCells] = useState(() => field(rng(7)));
  const [cause, setCause] = useState(-1);

  useEffect(() => {
    if (calm) return;
    // Every tick a handful of cells change, so the field breathes rather than blinks.
    const t = setInterval(() => {
      setCells((prev) => {
        const next = prev.slice();
        for (let k = 0; k < 10; k++) {
          const i = Math.floor(Math.random() * next.length);
          next[i] = Math.random() < chance(i) ? 1 + Math.floor(Math.random() * 3) : 0;
        }
        return next;
      });
    }, 700);
    // Now and then one cell low in the field is marked yellow for a moment: the cause.
    const m = setInterval(() => {
      const r = ROWS - 2 - Math.floor(Math.random() * 3);
      const c = 4 + Math.floor(Math.random() * (COLS - 8));
      setCause(r * COLS + c);
      setTimeout(() => setCause(-1), 1800);
    }, 4200);
    return () => {
      clearInterval(t);
      clearInterval(m);
    };
  }, [calm]);

  return (
    <section id="close" className="relative isolate overflow-hidden bg-[#090909] px-5 pt-20 text-[#eceae3] md:px-10 md:pt-28" aria-labelledby="close-title">
      {/* Faint scanlines, the same texture as the other ink panels on the page. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 opacity-60" style={SCANLINES} />
      <div className="relative z-10 mx-auto flex max-w-[1200px] flex-col items-center text-center">
        <p className={`text-[#eceae3]/55 ${LABEL}`}>Your next failed run</p>
        <h2 id="close-title" className="mt-6 font-pixel text-[clamp(2.8rem,7vw,6.5rem)] leading-[0.88] tracking-[-0.07em]">
          Know which step broke.
          <span className="block text-[#eceae3]/40">Before your users do.</span>
        </h2>
        <p className={`mt-6 max-w-lg text-balance text-[#eceae3]/70 ${BODY}`}>Every run recorded, the step that caused a failure marked. Free to start, about five minutes to set up.</p>
        <div className="mt-8 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap sm:justify-center">
          <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("ink")}`}>
            Start tracing free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
          <CopyPromptButton wide className={secondary("ink")} />
        </div>
      </div>

      {/* The dissolving field. Decorative: the words above say it. Faded at every edge so it rises
          out of the dark and sinks into the footer rather than sitting in a box. */}
      <div
        aria-hidden="true"
        className="relative mx-auto -mt-6 w-full max-w-[1280px] md:-mt-10"
        style={{
          maskImage: "linear-gradient(180deg, transparent 0%, black 45%, black 72%, transparent 100%), linear-gradient(90deg, transparent 0%, black 18%, black 82%, transparent 100%)",
          maskComposite: "intersect",
          WebkitMaskComposite: "source-in",
        }}
      >
        {/* The low yellow glow the field sits in. */}
        <span className="absolute inset-x-0 bottom-0 h-full" style={{ background: "radial-gradient(ellipse 55% 75% at 50% 100%, rgba(244,212,77,0.22), rgba(244,212,77,0.06) 55%, transparent 75%)" }} />
        <div className="relative grid border-l border-t border-[#eceae3]/[0.07]" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}>
          {cells.map((v, i) => (
            <span
              key={i}
              className="aspect-square border-b border-r border-[#eceae3]/[0.07] transition-colors duration-700 ease-out"
              style={{ backgroundColor: i === cause ? "#f4d44d" : SHADE[v] }}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
