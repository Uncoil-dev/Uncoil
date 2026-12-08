"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { useCase } from "./case-state";
import { CopyPromptButton } from "./copy-prompt";
import { BODY, EASE, LABEL, primary, secondary } from "./ui";
import { useCalm } from "./use-calm";

// The closing scene: the example run as six big step blocks on ink. They light up one by one
// like a run being recorded, step 06 fails, then a stepped line walks back to the step that
// caused it, which turns yellow. That is the product in one move, under the last call to start.

const two = (n: number) => String(n).padStart(2, "0");
/** Each block lights this long after the one before it; the walk back starts after the last. */
const STEP = 0.28;

/** The faint scanlines on the closing panel; the seam above it draws them too. */
export const SCANLINES = { backgroundImage: "repeating-linear-gradient(0deg, rgba(236,234,227,0.035) 0 1px, transparent 1px 6px)" } as const;

export function Closing() {
  const c = useCase();
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { amount: 0.4 });
  // Replays every few seconds while on screen, so a visitor who lingers sees it again.
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!seen || calm) return;
    const t = setInterval(() => setRound((r) => r + 1), 8000);
    return () => clearInterval(t);
  }, [seen, calm]);
  const play = seen || calm;
  // The cause block's text turns ink once its block has turned yellow.
  const [litRound, setLitRound] = useState(-1);
  useEffect(() => {
    if (!play || calm) return;
    const t = setTimeout(() => setLitRound(round), (6 * STEP + 1.4) * 1000);
    return () => clearTimeout(t);
  }, [play, calm, round]);
  const lit = calm || litRound === round;
  const at = (d: number) => (calm ? 0 : d);
  const cause = c.cause;
  const walkStart = 6 * STEP + 0.5;

  return (
    <section id="close" className="relative isolate overflow-hidden bg-[#090909] px-5 py-16 text-[#eceae3] md:px-10 md:py-24" aria-labelledby="close-title">
      {/* Faint scanlines, the same texture as the other ink panels on the page. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 opacity-60" style={SCANLINES} />
      <div className="mx-auto w-full max-w-[1280px]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end lg:gap-14">
          <div>
            <p className={`text-[#eceae3]/55 ${LABEL}`}>Your next failed run</p>
            <h2 id="close-title" className="mt-5 font-pixel text-[clamp(2.6rem,5.4vw,5.5rem)] leading-[0.9] tracking-[-0.07em] text-balance">
              Know which step broke.
              <span className="block text-[#eceae3]/40">Before your users do.</span>
            </h2>
          </div>
          <div>
            <p className={`max-w-md text-[#eceae3]/75 ${BODY}`}>Every run recorded. When one fails, the step that caused it is marked. Free to start, about five minutes to set up.</p>
            <div className="mt-6 grid w-full gap-4 sm:flex sm:w-fit sm:flex-wrap">
              <Link href={appHref("/sign-up")} className={`w-full sm:w-auto ${primary("ink")}`}>
                Start tracing free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <CopyPromptButton wide className={secondary("ink")} />
            </div>
          </div>
        </div>

        {/* The run. Decorative: the same story is told in words above and all through the page. */}
        <div aria-hidden="true" className="relative mt-14 md:mt-16">
          {/* The walk back from the failed step to its cause, drawn above the blocks. */}
          <svg key={`walk-${round}`} viewBox="0 0 600 40" preserveAspectRatio="none" className="hidden h-10 w-full md:block">
            {cause < 6 && (
              <>
                <motion.path
                  d={`M${(5 + 0.5) * 100} 40 V12 H${(cause - 1 + 0.5) * 100} V40`}
                  fill="none"
                  stroke="#f4d44d"
                  strokeWidth="3"
                  initial={calm ? false : { pathLength: 0 }}
                  animate={play ? { pathLength: 1 } : undefined}
                  transition={{ duration: 0.9, delay: at(walkStart), ease: EASE }}
                />
              </>
            )}
          </svg>
          <ol ref={ref} key={`run-${round}`} className="grid grid-cols-3 gap-2 md:grid-cols-6 md:gap-3">
            {c.steps.map((s, i) => {
              const n = i + 1;
              const failed = n === 6;
              const isCause = n === cause;
              // Text on a lit block (the failed one, or the cause once it is yellow) is ink.
              const ink = (failed && !isCause) || (isCause && lit);
              return (
                <li key={s.name} className="relative">
                  <motion.div
                    className="relative flex aspect-square flex-col justify-between border-2 border-[#eceae3]/20 p-3 md:p-4"
                    initial={calm ? false : { backgroundColor: "rgba(236,234,227,0)", borderColor: "rgba(236,234,227,0.2)" }}
                    animate={
                      play
                        ? {
                            backgroundColor: isCause ? ["rgba(236,234,227,0)", "rgba(236,234,227,0.08)", "#f4d44d"] : failed ? ["rgba(236,234,227,0)", "#eceae3"] : ["rgba(236,234,227,0)", "rgba(236,234,227,0.08)"],
                            borderColor: isCause ? "#f4d44d" : failed ? "#eceae3" : "rgba(236,234,227,0.35)",
                          }
                        : undefined
                    }
                    transition={{ duration: 0.35, delay: at(i * STEP), ease: EASE, ...(isCause ? { backgroundColor: { duration: 0.35, times: [0, 0.4, 1], delay: at(i * STEP), ease: EASE } } : {}) }}
                  >
                    <span className={`font-pixel text-[clamp(1.8rem,3.6vw,3.5rem)] leading-none tracking-[-0.06em] transition-colors duration-300 ${ink ? "text-[#090909]" : ""}`}>{two(n)}</span>
                    <span className="min-w-0 font-mono text-[11px] leading-4">
                      <span className={`block truncate transition-colors duration-300 ${ink ? "text-[#090909]" : "text-[#eceae3]/85"}`}>{s.name}</span>
                      <span className={`block truncate transition-colors duration-300 ${ink ? "text-[#090909]/65" : "text-[#eceae3]/45"}`}>{failed ? c.failShort : isCause ? c.causeShort : s.note}</span>
                    </span>
                  </motion.div>
                  {(failed || isCause) && (
                    <motion.span
                      className={`absolute -top-3 left-3 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.14em] ${isCause ? "bg-[#f4d44d] text-[#090909]" : "bg-[#eceae3] text-[#090909]"}`}
                      initial={calm ? false : { opacity: 0, y: 4 }}
                      animate={play ? { opacity: 1, y: 0 } : undefined}
                      transition={{ duration: 0.3, delay: at(isCause ? walkStart + 0.9 : 5 * STEP + 0.2), ease: EASE }}
                    >
                      {isCause ? "Cause" : "Failed"}
                    </motion.span>
                  )}
                </li>
              );
            })}
          </ol>
          <p className={`mt-4 text-[#eceae3]/45 ${LABEL}`}>Example run · {c.label}</p>
        </div>
      </div>
    </section>
  );
}
