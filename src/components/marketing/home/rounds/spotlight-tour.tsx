"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "../eyebrow";
import { useCalm } from "../use-calm";
import { AFTER_EYEBROW, AFTER_HEADLINE, BODY, EASE, H2, LABEL, SECTION, WRAP } from "../ui";

// Each stop frames one part of a real failed run from the demo project, in percent of the picture.
const STOPS = [
  { title: "What it cost", line: "1.98 s, $0.00332 and 5 steps, before you open anything.", box: { x: 0.6, y: 8.2, w: 45.5, h: 5.2 } },
  { title: "That it failed", line: "The run says it failed, which step, and the error, in one line.", box: { x: 0.4, y: 14.6, w: 98.8, h: 6 } },
  { title: "The step that broke", line: "lookup_order is red. Every other step finished fine.", box: { x: 0.2, y: 64.5, w: 53.4, h: 10.5 } },
  { title: "Why it broke", line: "The tool could not find that order for this customer. Its input is right below.", box: { x: 54.6, y: 37.5, w: 44.6, h: 49.5 } },
] as const;

/** Spotlight: one real failed run, with a spotlight that walks through its four useful parts. */
export function SpotlightTour() {
  const calm = useCalm();
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (calm || held) return;
    const id = setInterval(() => setAt((n) => (n + 1) % STOPS.length), 3400);
    return () => clearInterval(id);
  }, [calm, held]);
  const b = STOPS[at].box;

  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="night-tour-title">
      <div className={WRAP}>
        <Eyebrow n="A" on="cream">One failed run</Eyebrow>
        <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
          <h2 id="night-tour-title" className={`max-w-[13ch] ${H2}`}>Read a failed run in four looks.</h2>
          <p className={`max-w-sm text-black/75 ${BODY}`}>This is the real trace view, on a run from the demo project.</p>
        </div>
        <div className={`${AFTER_HEADLINE} grid gap-8 lg:grid-cols-[17rem_1fr] lg:gap-10`} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
          <ol className="flex flex-col gap-2 lg:order-none">
            {STOPS.map((s, i) => (
              <li key={s.title}>
                <button type="button" onClick={() => setAt(i)} aria-pressed={i === at}
                  className={`w-full border-l-4 py-3 pl-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${i === at ? "border-[#090909] text-[#090909]" : "border-black/15 text-black/45 hover:text-black/75"}`}>
                  <span className={`block ${LABEL}`}>{String(i + 1).padStart(2, "0")}</span>
                  <span className="mt-1 block font-pixel text-[clamp(1.5rem,2.2vw,2rem)] leading-[0.95] tracking-[-0.05em]">{s.title}</span>
                  <span className={`mt-2 block text-[15px] leading-6 transition-[opacity,max-height] duration-500 ${i === at ? "max-h-24 opacity-100" : "max-h-0 overflow-hidden opacity-0"}`}>{s.line}</span>
                </button>
              </li>
            ))}
            <li className="mt-4">
              <Link href="/demo/project/tracing" className={`inline-flex min-h-11 items-center gap-2 underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${LABEL}`}>Open this run in the demo <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
            </li>
          </ol>
          <figure className="relative self-start border-2 border-[#090909] bg-[#090909] shadow-[12px_12px_0_0_#f4d44d,12px_12px_0_2px_#090909]">
            <div className="relative overflow-hidden">
              <Image src="/images/product-screens/trace-2.webp" alt="A failed run in the trace viewer: cost and time on top, a red failed banner, the tree of steps with lookup_order in red, and its error and input on the right." width={2000} height={958} sizes="(min-width: 1280px) 960px, 100vw" className="block h-auto w-full" />
              <motion.div aria-hidden="true" className="pointer-events-none absolute outline-2 outline-[#f4d44d] [box-shadow:0_0_0_200vmax_rgba(9,9,9,0.62)]"
                initial={false} animate={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }} transition={{ duration: calm ? 0 : 0.7, ease: EASE }} />
            </div>
            <figcaption className={`flex justify-between px-4 py-3 text-[#eceae3]/55 ${LABEL}`}><span>Trace view · order-status</span><span>Example data</span></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
