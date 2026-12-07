"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { H2 } from "../ui";
import { useCalm } from "../use-calm";
import { EASE, Pixels } from "./broke-simple";

const SRC = "/images/product-screens/costs-2.webp";
const RUN = ["............", "..########..", "..#......#..", "..#.yyyy.#..", "..#......#..", "..#.yy...#..", "..#......#..", "..#.yyy..#..", "..#......#..", "..#.#.#.##..", "..##.#.#.#..", "............"];
const DAY = ["............", "............", ".........yy.", ".........yy.", "......##.yy.", "......##.yy.", "...##.##.yy.", "...##.##.yy.", "##.##.##.yy.", "##.##.##.yy.", "############", "............"];
const MODEL = ["............", ".....yy.....", ".....yy.....", "..#......#..", "...#.##.#...", "....####....", "yy.######.yy", "....####....", "...#.##.#...", "..#......#..", ".....yy.....", ".....yy....."];

/** Each note and where it sits on the Costs screen (2000 x 1101), in percent of the screen. */
const NOTES = [
  { icon: RUN, title: "Per run", text: "Every model call is priced and added up.", spot: { left: 20.9, top: 10.2, width: 19.5, height: 13.4 } },
  { icon: DAY, title: "Per day", text: "Spot the day the bill jumped.", spot: { left: 1.3, top: 25.8, width: 97.4, height: 29.7 } },
  { icon: MODEL, title: "Per model", text: "See which model takes most of it.", spot: { left: 1.3, top: 57.8, width: 48.1, height: 40.2 } },
] as const;

/** The panel's own texture: close diagonal hatching, the same hand as the marks on the page. */
const HATCH = {
  backgroundColor: "#d6d3c8",
  backgroundImage: "repeating-linear-gradient(135deg, rgba(9,9,9,0.16) 0 1px, transparent 1px 5px)",
} as const;

/**
 * Costs. The heading runs across the top. Under it, the real Costs screen is set into a hatched
 * panel and cut off by the panel's right and bottom edges; the sentence, three notes and the
 * button sit beside it. The notes take turns and move a yellow frame to their part of the screen.
 */
export function CostsSet() {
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
    <section className="px-5 py-20 text-[#090909] md:px-10 md:py-28" aria-labelledby="costs-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <h2 id="costs-title" className={H2}>
          See what every run costs.
          <span className="block text-[#090909]/40">By run, by day, by model.</span>
        </h2>

        <div className="mt-14 grid items-center gap-x-16 gap-y-12 md:mt-20 lg:grid-cols-12">
          <motion.div
            initial={calm ? false : { opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: EASE }}
            className="relative lg:col-span-7"
          >
            <span aria-hidden="true" className="absolute -left-2 -top-2 size-4 border-l-2 border-t-2 border-[#090909]" />
            <span aria-hidden="true" className="absolute -right-2 -top-2 size-4 border-r-2 border-t-2 border-[#090909]" />
            <span aria-hidden="true" className="absolute -bottom-2 -left-2 size-4 border-b-2 border-l-2 border-[#090909]" />
            <span aria-hidden="true" className="absolute -bottom-2 -right-2 size-4 border-b-2 border-r-2 border-[#090909]" />
            <div className="relative aspect-[4/3] overflow-hidden border border-[#090909]/25" style={HATCH}>
              <div className="absolute left-[7%] top-[9%] w-[142%] overflow-hidden border border-[#090909] shadow-[-10px_-10px_0_0_rgba(9,9,9,0.12)]">
                <Image
                  src={SRC}
                  alt="The Costs screen: total cost, cost per trace, a bar for each day, and the spend split by model."
                  width={2000}
                  height={1101}
                  sizes="(min-width: 1024px) 1050px, 142vw"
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

          <div className="lg:col-span-5">
            <p className="max-w-[30ch] text-xl leading-8">Uncoil prices every model call as it happens, so you always know where the money goes.</p>
            <ul className="mt-9 border-b border-[#090909]/15" onMouseLeave={() => setHeld(false)}>
              {NOTES.map((n, i) => (
                <li key={n.title}>
                  <button
                    type="button"
                    aria-pressed={on === i}
                    onMouseEnter={() => { setOn(i); setHeld(true); }}
                    onFocus={() => { setOn(i); setHeld(true); }}
                    onClick={() => { setOn(i); setHeld(true); }}
                    className={`grid w-full grid-cols-[2.25rem_1fr] items-center gap-x-4 border-t py-4 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-[#090909]/15 opacity-55"}`}
                  >
                    <Pixels icon={n.icon} />
                    <span>
                      <span className="block text-lg font-medium">{n.title}</span>
                      <span className="block text-black/70">{n.text}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Link
              href="/demo/project"
              className="mt-9 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              Open the demo <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
