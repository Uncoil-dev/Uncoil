"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCase } from "../case-state";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";

// "Where it broke", told as the issue Uncoil opens for a failed run: the picked example's
// headline (it failed at step 6, it broke earlier), then the real trace view of a failed demo run
// with Ask AI's answer to "What went wrong in this trace?" (2000 x 814).

const SRC = "/images/product-screens/ask-cause-2.webp";
const ALT = "A failed run in Uncoil's trace view: the red Failed line names lookup_order and its ValidationError, the step tree marks lookup_order, and Ask AI answers that the first thing to fail was lookup_order, with a link to that step.";

// 12x12 pixel icons in the homepage's two-colour sprite style: "#" ink, "y" yellow.
const FLAG = ["............", ".#..........", ".#yyyyyyy...", ".#yyyyyyy...", ".#yyyyyyy...", ".#yyyyyyy...", ".#..........", ".#..........", ".#..........", ".#..........", "####........", "............"];
const SAYS = ["............", "############", "#..........#", "#.yyyyyyy..#", "#..........#", "#.yyyyy....#", "#..........#", "############", "...##.......", "...#........", "............", "............"];
const JUMP = ["............", "....######..", "....#....#..", "....#.yy.#..", "y...#.yy.#..", "yy..#....#..", "yyy.######..", "yyyy........", "yyy.........", "yy..........", "y...........", "............"];

/**
 * Each note, the part of the picture it frames and, on phones, the part the picture zooms to so
 * the words stay readable (all in percent of the picture; the phone window is 16:11).
 */
const NOTES = [
  { icon: FLAG, title: "The failed run", text: "The run is marked failed, with the step and its error on one line at the top.", spot: { left: 0.4, top: 16.6, width: 99.2, height: 7.8 }, view: { left: 0, top: 0, width: 50 } },
  { icon: SAYS, title: "What went wrong, in words", text: "Ask what went wrong and get a plain answer about the first step that failed.", spot: { left: 54.6, top: 46.2, width: 44.4, height: 39.6 }, view: { left: 52, top: 18.9, width: 48 } },
  { icon: JUMP, title: "Straight to the step", text: "Every answer links the steps it is about. One click opens that step in the trace.", spot: { left: 0.4, top: 77.2, width: 53.4, height: 10.2 }, view: { left: 0, top: 8.8, width: 54 } },
] as const;

/** The panel's own texture: faint chevrons pointing back, like reading a run from its end. */
const BACK = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='56' height='40'><g fill='none' stroke='%23eceae3' stroke-width='1.4' opacity='0.07'><path d='M20 6 L12 12 L20 18'/><path d='M48 26 L40 32 L48 38'/></g></svg>")`,
} as const;

/** The thin yellow frame on the picture; everything outside it dims. */
function Frame({ spot }: { spot: { left: number; top: number; width: number; height: number } }) {
  return (
    <motion.span
      aria-hidden="true"
      initial={false}
      animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
      transition={{ duration: 0.6, ease: EASE }}
      className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.5)]"
    />
  );
}

function Icon({ icon }: { icon: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#090909"} />)))}
    </svg>
  );
}

/**
 * Where it broke. A big dark panel with faint backward chevrons holds the picked example's
 * headline, a line and a button; the real trace view with Ask AI's answer hangs out of its bottom
 * edge on a yellow hard shadow. Three notes below take turns and move a yellow frame to their part.
 */
export function BrokeIssue() {
  const c = useCase();
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % NOTES.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const { spot, view } = NOTES[on];
  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  return (
    <section id="break" className="scroll-mt-16 px-5 py-24 md:px-10 md:py-32" aria-labelledby="ed-break-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={BACK} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="ed-break-title" className="font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.88] tracking-[-0.06em] text-balance">
            It failed at step 6. <span className="text-[#eceae3]/45">{c.brokeLead ?? "It broke at"} {c.brokeAt}</span>
          </h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">The error shows up at the end, but the cause is often earlier. Uncoil marks the first step that failed and tells you what went wrong in plain words.</p>
            <Link
              href="/demo/project/tracing"
              className="mt-6 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              Open a failed run <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
        <motion.div
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
          className="relative -mb-20 mt-14 shadow-[10px_10px_0_0_#f4d44d] md:-mb-28 md:mt-20 lg:mx-16"
        >
          <div className="relative aspect-[16/11] overflow-hidden md:hidden">
            <motion.div
              className="absolute left-0 top-0"
              initial={false}
              animate={{ width: `${10000 / view.width}%`, x: `-${view.left}%`, y: `-${view.top}%` }}
              transition={{ duration: 0.7, ease: EASE }}
            >
              <Image src={SRC} alt={ALT} width={2000} height={814} sizes="250vw" className="block h-auto w-full" />
              <Frame spot={spot} />
            </motion.div>
          </div>
          <div className="relative hidden overflow-hidden md:block">
            <Image
              src={SRC}
              alt={ALT}
              width={2000}
              height={814}
              sizes="(min-width: 1360px) 1100px, 100vw"
              className="block h-auto w-full"
            />
            <Frame spot={spot} />
          </div>
        </motion.div>
      </div>
      <ol className="mx-auto mt-32 grid w-full max-w-[1280px] text-[#090909] md:grid-cols-3 md:px-10" onMouseLeave={() => setHeld(false)}>
        {NOTES.map((n, i) => (
          <li key={n.title}>
            <button
              type="button"
              aria-pressed={on === i}
              onMouseEnter={() => pick(i)}
              onFocus={() => pick(i)}
              onClick={() => pick(i)}
              className={`grid h-full w-full grid-cols-[2.25rem_1fr] gap-x-3 border-t-2 px-1 pb-2 pt-5 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] md:pr-8 ${on === i ? "border-[#090909]" : "border-[#090909]/15 opacity-50"}`}
            >
              <Icon icon={n.icon} />
              <span>
                <span className="block text-lg font-medium">{n.title}</span>
                <span className="mt-0.5 block text-black/70">{n.text}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
