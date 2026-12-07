"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { EASE, Pixels } from "./broke-simple";

const SRC = "/images/product-screens/costs-2.webp";
const RUN = ["............", "..########..", "..#......#..", "..#.yyyy.#..", "..#......#..", "..#.yy...#..", "..#......#..", "..#.yyy..#..", "..#......#..", "..#.#.#.##..", "..##.#.#.#..", "............"];
const MODEL = ["............", ".....yy.....", ".....yy.....", "..#......#..", "...#.##.#...", "....####....", "yy.######.yy", "....####....", "...#.##.#...", "..#......#..", ".....yy.....", ".....yy....."];
const AGENT = ["............", ".....yy.....", ".....##.....", "..########..", "..#......#..", "..#.y..y.#..", "..#......#..", "..#.####.#..", "..########..", "...#....#...", "..##....##..", "............"];

/** Each note and where it sits on the Costs screen (2000 x 1101), in percent of the screen. */
const NOTES = [
  { icon: RUN, title: "Per run", text: "Every model call is priced and added up, so each run has a cost.", spot: { left: 20.9, top: 10.2, width: 19.5, height: 13.4 }, cut: { x: 0.208, y: 0.1, w: 0.39, h: 0.135 } },
  { icon: MODEL, title: "Per model", text: "See which model takes most of the bill.", spot: { left: 1.3, top: 57.8, width: 48.1, height: 40.2 }, cut: { x: 0.013, y: 0.578, w: 0.481, h: 0.222 } },
  { icon: AGENT, title: "Per agent", text: "Compare what one run costs in each of your agents.", spot: { left: 50.6, top: 57.8, width: 48.1, height: 40.2 }, cut: { x: 0.506, y: 0.578, w: 0.481, h: 0.222 } },
] as const;

/** The section's own texture: a pixel bar chart standing on its floor. It crosses the seam and flips tone with the ground. */
const DAYS = [3, 3, 9, 10, 9, 11, 11, 5, 4, 12, 11, 11, 11, 12, 7, 5, 11, 11, 10, 11, 12, 7, 5, 12, 12, 13, 11, 13, 7, 5, 4];

const BARS = [...DAYS, ...DAYS.slice(2), ...DAYS.slice(5, 20)];

function Ledger({ calm }: { calm: boolean }) {
  const rows = 14;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${BARS.length * 3} ${rows}`} preserveAspectRatio="none" shapeRendering="crispEdges" className="absolute inset-x-0 bottom-0 h-[30%] w-full mix-blend-difference">
      {BARS.map((h, i) => (
        <motion.rect
          key={i}
          x={i * 3}
          width="2"
          y={rows - h}
          height={h}
          fill="#eceae3"
          opacity={0.07}
          style={{ transformBox: "fill-box", transformOrigin: "bottom" }}
          initial={calm ? false : { scaleY: 0 }}
          whileInView={{ scaleY: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7, ease: EASE, delay: i * 0.012 }}
        />
      ))}
    </svg>
  );
}

/**
 * Costs. A dark strip stands on the left of the paper page with a pixel bar chart for a texture;
 * the heading and the real Costs screen both cross its edge. The notes take turns and move a
 * yellow frame to their part of the screen.
 */
export function CostsSeam() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % NOTES.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const { spot, cut } = NOTES[on];
  return (
    <section className="relative overflow-x-clip text-[#090909]" aria-labelledby="costs-title">
      <div aria-hidden="true" className="absolute inset-y-0 left-0 w-[36%] bg-[#090909] max-lg:hidden">
      </div>
      <div aria-hidden="true" className="absolute inset-0 max-lg:hidden">
        <Ledger calm={calm} />
      </div>
      <div className="relative mx-auto w-full max-w-[1360px] px-5 py-24 md:px-10 md:py-32">
        <h2 id="costs-title" className="font-pixel text-[clamp(3.25rem,8.6vw,8.75rem)] leading-[0.84] tracking-[-0.06em] lg:text-[#eceae3] lg:mix-blend-difference">
          See what every
          <br />
          run costs.
        </h2>
        <div className="mt-14 grid gap-12 lg:grid-cols-12">
          <div className="lg:col-span-3 lg:pt-6 lg:text-[#eceae3]">
            <p className="max-w-[26ch] text-lg leading-8 lg:text-[#eceae3]/85">Uncoil prices every model call as it happens. You see the cost of each run, each model and each agent.</p>
            <Link
              href="/demo/project"
              className="mt-7 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current lg:shadow-[5px_5px_0_0_#eceae3]"
            >
              Open the demo <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          <div className="lg:col-span-9">
            <motion.div
              initial={calm ? false : { opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.7, ease: EASE }}
              className="relative"
            >
              <span aria-hidden="true" className="absolute -left-3 -top-3 size-5 border-l-2 border-t-2 border-[#f4d44d]" />
              <span aria-hidden="true" className="absolute -bottom-3 -right-3 size-5 border-b-2 border-r-2 border-[#090909]" />
              <div className="relative overflow-hidden border border-[#090909] shadow-[12px_12px_0_0_#090909]">
                <Image
                  src={SRC}
                  alt="The Costs screen: total cost, cost per trace, cost per day, and the spend split by model and by agent."
                  width={2000}
                  height={1101}
                  sizes="(min-width: 1024px) 70vw, 100vw"
                  className="block h-auto w-full"
                />
                <motion.span
                  aria-hidden="true"
                  initial={false}
                  animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
                  transition={{ duration: 0.6, ease: EASE }}
                  className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.35)]"
                />
              </div>
              <div aria-hidden="true" className="absolute -right-6 -top-20 z-10 hidden w-[44%] border border-[#090909] bg-[#0c0f14] shadow-[8px_8px_0_0_#f4d44d] lg:block">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={on}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="h-full w-full bg-no-repeat"
                    style={{
                      aspectRatio: `${cut.w * 2000} / ${cut.h * 1101}`,
                      backgroundImage: `url(${SRC})`,
                      backgroundSize: `${100 / cut.w}% auto`,
                      backgroundPosition: `${(cut.x / (1 - cut.w)) * 100}% ${(cut.y / (1 - cut.h)) * 100}%`,
                    }}
                  />
                </AnimatePresence>
              </div>
            </motion.div>
            <ol className="mt-14 grid gap-x-8 md:grid-cols-3 lg:ml-36" onMouseLeave={() => setHeld(false)}>
              {NOTES.map((n, i) => (
                <li key={n.title}>
                  <button
                    type="button"
                    aria-pressed={on === i}
                    onMouseEnter={() => { setOn(i); setHeld(true); }}
                    onFocus={() => { setOn(i); setHeld(true); }}
                    onClick={() => { setOn(i); setHeld(true); }}
                    className={`relative grid h-full w-full grid-cols-[2.25rem_1fr] gap-x-3 border-t-2 px-1 pb-2 pt-5 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-[#090909]/15 opacity-55"}`}
                  >
                    <span aria-hidden="true" className={`absolute -top-[7px] left-0 size-3 border-2 border-[#090909] transition-colors duration-300 ${on === i ? "bg-[#f4d44d]" : "bg-[#e7e5dd]"}`} />
                    <Pixels icon={n.icon} />
                    <span>
                      <span className="block text-lg font-medium">{n.title}</span>
                      <span className="mt-0.5 block text-black/70">{n.text}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
