"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { motion, useInView } from "framer-motion";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { Corners } from "@/components/marketing/home/rounds/broke-simple";
import { Sprite, type ArtName } from "@/components/marketing/home/rounds/stack-art";
import { EASE } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";

/** The failed order-status run's step tree from the demo project, at four times screen size. Boxes are in half-size pixels. */
const SHOT = { src: "/images/product-screens/trace-tree-4x-2.webp", alt: "A traced run in Uncoil: order-status took 2.00 s, with two model calls priced in dollars and tokens, a get_customer tool call, and lookup_order failing with ValidationError." } as const;
const W = 1262;
const H = 690;
type Box = { x: number; y: number; w: number; h: number };
const row = (top: number, bottom: number): Box => ({ x: 4, y: top, w: 1254, h: bottom - top });
const RUN = row(226, 310);
const MINI = row(318, 404);
const LOOKUP = row(496, 592);
const BIG = row(594, 686);

const NOTES: readonly { art: ArtName; title: string; text: string; frames: readonly Box[] }[] = [
  { art: "agent", title: "One trace per run", text: "Named after your agent, with how long the whole run took.", frames: [RUN] },
  { art: "model", title: "Every model call", text: "The model, its time, its tokens and what it cost, priced for you.", frames: [MINI, BIG] },
  { art: "error", title: "The step that failed", text: "Tool calls are kept too. The one that broke is marked, with its error.", frames: [LOOKUP] },
];

const hole = (b: Box) => `M${b.x} ${b.y} V${b.y + b.h} H${b.x + b.w} V${b.y} Z`;

/**
 * What shows up after setup? A night panel with the heading and three notes on the left and a
 * real traced run on the right, hanging out of the panel's bottom edge on a yellow shadow. When it
 * scrolls into view the notes take turns once, moving the yellow frames onto their rows and
 * dimming the rest; then it holds. Picking a note moves the frames there.
 */
export function WhatYouGet() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, margin: "-25% 0px" });
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!seen || held || calm || on >= NOTES.length - 1) return;
    const t = setTimeout(() => setOn((i) => i + 1), 2200);
    return () => clearTimeout(t);
  }, [seen, held, calm, on]);

  const [a, b = { x: a.x + a.w, y: a.y, w: 0, h: a.h }] = NOTES[on].frames;
  const move = { duration: calm ? 0 : 0.5, ease: EASE };
  const dim = `M0 ${RUN.y - 6} H${W} V${H} H0 Z ${hole(a)} ${hole(b)}`;

  return (
    <section className="px-5 pb-24 pt-12 md:px-10 md:pb-32 md:pt-16" aria-labelledby="get-title">
      <div ref={ref} className="relative mx-auto w-full max-w-[1360px] bg-[#090909] px-5 pt-10 text-[#eceae3] md:px-14 md:pt-14">
        <DarkField edges="top" />
        <Corners />
        <div className="relative grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
          <div className="lg:pb-14">
            <h2 id="get-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
              What shows up.
            </h2>
            <p className="mt-5 max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">
              Wrap your agent, or use the setup for your framework, and the next run lands as one trace you can read step by step. This one is real.
            </p>
            <ul className="mt-8 grid gap-1">
              {NOTES.map((n, i) => (
                <li key={n.title}>
                  <button
                    type="button"
                    aria-pressed={on === i}
                    onClick={() => {
                      setOn(i);
                      setHeld(true);
                    }}
                    className={`grid w-full grid-cols-[28px_minmax(0,1fr)] gap-4 border-l-2 py-3 pl-4 text-left transition-[border-color,opacity] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] motion-reduce:transition-none ${on === i ? "border-[#f4d44d]" : `border-[#eceae3]/15 ${calm ? "" : "opacity-60 hover:opacity-100"}`}`}
                  >
                    <Sprite name={n.art} tone="night" className="mt-0.5 size-7" />
                    <span>
                      <span className="block text-lg font-medium leading-7">{n.title}</span>
                      <span className="mt-1 block text-[15px] leading-6 text-[#eceae3]/70">{n.text}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <motion.figure
            initial={calm ? false : { opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
            className="relative -mb-16 self-end shadow-[10px_10px_0_0_#f4d44d] md:-mb-20"
          >
            {/* On a phone only the tree's left half shows, so its rows stay readable. */}
            <div className="relative aspect-[600/690] overflow-hidden bg-[#0d0f13] sm:aspect-auto">
              <div className="absolute inset-y-0 left-0 w-[210.33%] sm:relative sm:w-full">
              <Image src={SHOT.src} alt={SHOT.alt} width={W * 2} height={H * 2} unoptimized className="block h-auto w-full" />
              <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
                <motion.path initial={false} animate={{ d: dim }} transition={move} fill="rgba(9,9,9,0.6)" fillRule="evenodd" />
                {[a, b].map((f, k) => (
                  <motion.rect key={k} initial={false} animate={{ x: f.x, y: f.y, width: f.w, height: f.h, opacity: f.w > 0 ? 1 : 0 }} transition={move} fill="none" stroke="#f4d44d" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                ))}
              </svg>
              </div>
            </div>
          </motion.figure>
        </div>
      </div>
    </section>
  );
}
