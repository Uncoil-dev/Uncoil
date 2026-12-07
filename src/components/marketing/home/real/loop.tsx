"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { AFTER_EYEBROW, AFTER_HEADLINE, H2, LABEL, SECTION, WRAP } from "../ui";
import { useCalm } from "../use-calm";
import { Mark } from "./window";

const STEPS = [
  { name: "Run", line: "Your agent runs. Every step is recorded.", tags: "steps, inputs, outputs", href: "/product/llm-calls" },
  { name: "Trace", line: "Open the run as a tree, with cost and time on each step.", tags: "tree, timeline, cost", href: "/product/trace-viewer" },
  { name: "Cause", line: "Ask AI names the step that went wrong, and why.", tags: "failed step, error", href: "/product/failures" },
  { name: "Fix", line: "Change the one thing you can point at, and run again.", tags: "prompt, tool, query", href: "/docs/quickstart" },
  { name: "Compare", line: "Both runs side by side: calls, cost and errors.", tags: "before, after", href: "/product/trace-viewer" },
] as const;

/** The loop from a failed run to a fix you have checked, as five linked stops. */
export function Loop() {
  const calm = useCalm();
  const [at, setAt] = useState(1);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STEPS.length), 2200);
    return () => clearInterval(id);
  }, [calm, held]);
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="loop-title">
      <div className={WRAP}>
        <Eyebrow n="03" on="cream">How a fix gets proven</Eyebrow>
        <h2 id="loop-title" className={`${AFTER_EYEBROW} max-w-[16ch] ${H2}`}>From a failed run to a <Mark>checked</Mark> fix.</h2>
        <div className={AFTER_HEADLINE}>
          <div aria-hidden="true" className={`mb-3 hidden grid-cols-5 gap-x-8 lg:grid ${LABEL}`}>
            <p className="col-span-3 border-b-2 border-[#090909] pb-2"><Mark>In production</Mark></p>
            <p className="col-span-2 border-b-2 border-[#090909] pb-2"><Mark>Before you ship</Mark></p>
          </div>
          <ol className="grid gap-4 lg:grid-cols-5 lg:gap-x-8" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
            {STEPS.map((s, i) => (
              <li key={s.name} className="relative">
                <Link href={s.href} className={`group flex h-full min-h-56 flex-col justify-between border-2 border-[#090909] p-5 transition-[transform,box-shadow,background-color,color] duration-300 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_0_#f4d44d,6px_6px_0_2px_#090909] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${i === at ? "bg-[#090909] text-[#eceae3]" : ""}`}>
                  <span className="flex items-start justify-between">
                    <span className={`${LABEL} ${i === at ? "text-[#eceae3]/60" : "text-black/55"}`}>{String(i + 1).padStart(2, "0")}</span>
                    {i === at && <span aria-hidden="true" className="size-3 bg-[#f4d44d]" />}
                  </span>
                  <span>
                    <span className="block font-pixel text-[clamp(1.9rem,3vw,2.75rem)] leading-[0.92] tracking-[-0.06em]">{s.name}</span>
                    <span className={`mt-3 block text-base leading-6 ${i === at ? "text-[#eceae3]/85" : "text-black/75"}`}>{s.line}</span>
                  </span>
                  <span className={`mt-4 block ${LABEL} ${i === at ? "text-[#f4d44d]" : "text-black/55"}`}>{s.tags}</span>
                </Link>
                {i < STEPS.length - 1 && <span aria-hidden="true" className="absolute -bottom-4 left-1/2 z-10 -translate-x-1/2 lg:-right-7 lg:bottom-auto lg:left-auto lg:top-1/2 lg:-translate-y-1/2 lg:translate-x-0"><svg viewBox="0 0 24 24" shapeRendering="crispEdges" className="size-6 rotate-90 lg:rotate-0"><path d="M0 11h18V8h2v2h2v2h2v2h-2v2h-2v2h-2v-3H0z" fill="#090909" /></svg></span>}
              </li>
            ))}
          </ol>
          <p className={`mt-8 flex items-center gap-4 ${LABEL}`}>
            <span aria-hidden="true" className="h-0.5 flex-1 bg-[#090909]" />
            <span className="border-2 border-[#090909] px-3 py-2">Ship it. The next failure starts the loop again.</span>
            <span aria-hidden="true" className="hidden h-0.5 flex-1 bg-[#090909] sm:block" />
          </p>
          <Link href="/product/trace-viewer" className={`mt-6 inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>More on the trace viewer <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </div>
      </div>
    </section>
  );
}
