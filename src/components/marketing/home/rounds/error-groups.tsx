"use client";

import { appHref } from "@/lib/app-links";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";

const SRC = "/images/product-screens/error-groups-2.webp";

const ROW = ["............", "############", "#..........#", "#.yy.####..#", "#..........#", "############", "#..........#", "#.##.####..#", "#..........#", "############", "............", "............"];
const COUNT = ["............", "............", ".#.#.#.#....", ".#.#.#.#....", ".#.#y#.#....", ".#.#.y.#....", ".#.#.#y#....", ".#.#.#.y....", ".#.#.#.#y...", "............", "............", "............"];
const TAG = ["............", "...#####....", "..#.....#...", ".#..yy...#..", ".#..yy....#.", "..#........#", "...#......#.", "....#....#..", ".....#..#...", "......##....", "............", "............"];

/** Each note and where it sits on the error groups screen (1488 x 824), in percent of it. */
const NOTES = [
  { icon: ROW, title: "One row per cause", text: "Ids, emails and values are ignored, so the same failure lands in one group.", spot: { left: 1, top: 31.5, width: 98, height: 22.5 } },
  { icon: COUNT, title: "How often", text: "Each group shows how many runs hit it, biggest first.", spot: { left: 1.2, top: 9.5, width: 6.6, height: 84 } },
  { icon: TAG, title: "Since which release", text: "See the version it started in and the latest one it still shows up in.", spot: { left: 7.6, top: 19, width: 35.5, height: 4.8 } },
] as const;

/** The panel's own texture: faint tally marks, four strokes and a slash, like counting by hand. */
const TALLY = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='44' height='34'><g stroke='%23eceae3' stroke-width='1.4' opacity='0.08'><path d='M6 8v16M11 8v16M16 8v16M21 8v16M3 21L24 11'/></g></svg>")`,
} as const;

function Icon({ icon }: { icon: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#090909"} />)))}
    </svg>
  );
}

/**
 * Error groups. A big dark panel marked with faint tally strokes holds the heading, a line and a
 * button; the real error groups list hangs out of its bottom edge on a yellow hard shadow. Three
 * notes below take turns and move a yellow frame to their part of the list.
 */
export function ErrorGroups() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % NOTES.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const spot = NOTES[on].spot;
  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };

  return (
    <section className="px-5 py-24 md:px-10 md:py-32" aria-labelledby="errors-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={TALLY} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="errors-title" className="font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.88] tracking-[-0.06em] text-balance">
            480 failures. One line to read.
          </h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">Uncoil groups failed runs that share a cause, so you fix the biggest one first instead of reading the same error all day.</p>
            <Link
              href={appHref("/demo/project")}
              className="mt-6 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              Open the demo <ArrowRight aria-hidden="true" className="size-4" />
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
          <div className="relative overflow-hidden">
            <Image src={SRC} alt="The error groups list: search_kb ConnectionError in 480 runs, lookup_order ValidationError in 179, and two rate limit errors, each with the release it started in and a Suggest a fix button." width={1488} height={824} sizes="(min-width: 1360px) 1100px, 100vw" className="block h-auto w-full" />
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
              transition={{ duration: 0.6, ease: EASE }}
              className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.5)]"
            />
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
