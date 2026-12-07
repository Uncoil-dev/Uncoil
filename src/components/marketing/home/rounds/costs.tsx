"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Corners, DASHES, EASE, Pixels } from "./broke-simple";

const RUN = ["............", "..########..", "..#......#..", "..#.yyyy.#..", "..#......#..", "..#.yy...#..", "..#......#..", "..#.yyy..#..", "..#......#..", "..#.#.#.##..", "..##.#.#.#..", "............"];
const MODEL = ["............", ".....yy.....", ".....yy.....", "..#......#..", "...#.##.#...", "....####....", "yy.######.yy", "....####....", "...#.##.#...", "..#......#..", ".....yy.....", ".....yy....."];
const AGENT = ["............", ".....yy.....", ".....##.....", "..########..", "..#......#..", "..#.y..y.#..", "..#......#..", "..#.####.#..", "..########..", "...#....#...", "..##....##..", "............"];

/** Each note and where it sits on the costs picture (2000 x 1101), in percent of the picture. */
const NOTES = [
  { icon: RUN, title: "Per run", text: "Every model call is priced and added up, so each run has a cost.", spot: { left: 20.9, top: 10.2, width: 19.5, height: 13.4 } },
  { icon: MODEL, title: "Per model", text: "See which model takes most of the bill.", spot: { left: 1.3, top: 57.8, width: 48.1, height: 40.2 } },
  { icon: AGENT, title: "Per agent", text: "Compare what one run costs in each of your agents.", spot: { left: 50.6, top: 57.8, width: 48.1, height: 40.2 } },
] as const;

/**
 * Costs: the text column sits on the page; the real Costs screen sits on a dark panel that runs
 * off the right edge. The notes take turns and move a yellow frame to their part of the screen.
 */
export function Costs() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % NOTES.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const spot = NOTES[on].spot;
  return (
    <section className="overflow-x-clip py-24 text-[#090909] md:py-32" aria-labelledby="costs-title">
      <div className="mx-auto w-full max-w-[1360px] px-5 md:px-10">
        <h2 id="costs-title" className="font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.88] tracking-[-0.06em] text-balance">
          See what every run costs.
        </h2>
        <div className="mt-7 flex flex-wrap items-center gap-x-10 gap-y-6">
          <p className="max-w-[44ch] text-lg leading-8 text-black/75">Uncoil prices every model call as it happens. You see the cost of each run, each model and each agent.</p>
          <Link
            href="/demo/project"
            className="inline-flex min-h-12 items-center gap-2 bg-[#090909] px-6 text-[15px] text-[#eceae3] shadow-[5px_5px_0_0_#f4d44d] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
          >
            Open the demo <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      </div>
      <div className="mx-auto mt-14 grid w-full max-w-[1360px] items-end gap-10 px-5 md:px-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,9fr)]">
        <ol onMouseLeave={() => setHeld(false)}>
          {NOTES.map((n, i) => (
            <li key={n.title}>
              <button
                type="button"
                aria-pressed={on === i}
                onMouseEnter={() => { setOn(i); setHeld(true); }}
                onFocus={() => { setOn(i); setHeld(true); }}
                onClick={() => { setOn(i); setHeld(true); }}
                className={`grid w-full grid-cols-[2.25rem_1fr] gap-x-3 border-t-2 px-1 py-5 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-[#090909]/15 opacity-50"}`}
              >
                <Pixels icon={n.icon} />
                <span>
                  <span className="block text-lg font-medium">{n.title}</span>
                  <span className="mt-0.5 block text-black/70">{n.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <motion.div
          initial={{ opacity: 0, x: 32 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE }}
          className="relative bg-[#090909] p-6 md:p-10 lg:-mr-[max(2.5rem,calc((100vw-1360px)/2+2.5rem))] lg:pr-0"
        >
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <Corners />
          <div className="relative shadow-[-10px_10px_0_0_#f4d44d]">
            <div className="relative overflow-hidden border border-[#eceae3]/25">
              <Image
                src="/images/product-screens/costs-2.webp"
                alt="The Costs screen: total cost, cost per trace, cost per day, and the spend split by model and by agent."
                width={2000}
                height={1101}
                sizes="(min-width: 1024px) 75vw, 100vw"
                className="block h-auto w-full"
              />
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
                transition={{ duration: 0.6, ease: EASE }}
                className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.3)]"
              />
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
