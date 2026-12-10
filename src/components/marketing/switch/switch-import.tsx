"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { motion, useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import {
  Corners,
  DASHES,
} from "@/components/marketing/home/rounds/broke-simple";
import { EASE, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { IMPORT_NOTES } from "./switch-data";

const W = 1263;
const H = 691;
const STEP_MS = 2600;

// 12 by 12 pixel icons for the three notes. "y" is yellow, "#" is cream.
const ICONS = [
  [
    "............",
    ".##########.",
    ".#........#.",
    ".#.yyyyyy.#.",
    ".#........#.",
    ".#.######.#.",
    ".#........#.",
    ".#.######.#.",
    ".#........#.",
    ".##########.",
    "............",
    "............",
  ],
  [
    "............",
    ".####.......",
    ".#yy#.......",
    ".####.......",
    "...#........",
    "...#..####..",
    "...####yy#..",
    "...#..####..",
    "...#........",
    "...#..####..",
    "...####yy#..",
    "......####..",
  ],
  [
    "............",
    ".....##.....",
    "....#yy#....",
    "...#.yy.#...",
    "..#..yy..#..",
    ".#...yy...#.",
    "..#..yy..#..",
    "...#.yy.#...",
    "....#yy#....",
    ".....##.....",
    "............",
    "............",
  ],
] as const;

function Icon({ rows }: { rows: readonly string[] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="size-7 shrink-0"
      shapeRendering="crispEdges"
    >
      {rows.flatMap((row, y) =>
        [...row].map((c, x) =>
          c === "." ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="1"
              height="1"
              fill={c === "y" ? "#f4d44d" : "#eceae3"}
            />
          ),
        ),
      )}
    </svg>
  );
}

/**
 * Can I bring my history? A night panel: the import commands and three notes on the left, a real
 * run in the trace tree hanging out of the panel's bottom edge on the right. The notes take turns
 * once when the panel scrolls into view, each moving a thin yellow frame to the part of the run it
 * names, then hold on the last; hovering or focusing a note picks it.
 */
export function SwitchImport() {
  const calm = useCalm();
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!inView || calm || held) return;
    if (on >= IMPORT_NOTES.length - 1) return;
    const t = setTimeout(() => setOn((i) => i + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [inView, calm, held, on]);

  const pick = (i: number) => {
    setOn(i);
    setHeld(true);
  };
  const m = IMPORT_NOTES[on].mark;

  return (
    <section
      id="import"
      className={`relative scroll-mt-16 ${SECTION} md:pb-28`}
      aria-labelledby="sw-import"
    >
      <div
        ref={ref}
        className={`${WRAP} relative border-2 border-[#090909] bg-[#090909] text-[#eceae3]`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={DASHES}
        />
        <Corners />
        <div className="relative grid gap-10 px-6 pt-10 md:px-10 md:pt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
          <div className="min-w-0 lg:pb-14">
            <h2
              id="sw-import"
              className="font-pixel text-[clamp(2.4rem,4vw,4rem)] leading-[0.9] tracking-[-0.07em] text-balance"
            >
              Bring your history.
            </h2>
            <p className="mt-5 max-w-[40ch] text-base leading-7 text-[#eceae3]/80 md:text-lg md:leading-8">
              Export your old traces, then import the file. Count first with a
              dry run, which sends nothing. Importing the same file twice makes
              no duplicates.
            </p>
            <pre className="mt-6 overflow-x-auto border-l-4 border-[#f4d44d] bg-[#eceae3]/[0.06] px-4 py-3 font-mono text-[12px] leading-6 text-[#eceae3]/90 md:text-[13px]">
              <code>
                {
                  "npx @uncoil.dev/sdk import observations.jsonl \\\n  --format langfuse-json --dry-run"
                }
              </code>
            </pre>
            <p className={`mt-3 text-[#eceae3]/55 ${LABEL}`}>
              Langfuse and LangSmith formats ship in the next SDK release
            </p>
            <ul className="mt-6 grid gap-1" onMouseLeave={() => setHeld(false)}>
              {IMPORT_NOTES.map((n, i) => (
                <li key={n.title}>
                  <button
                    type="button"
                    aria-pressed={on === i}
                    onClick={() => pick(i)}
                    onMouseEnter={() => pick(i)}
                    onFocus={() => pick(i)}
                    className={`flex w-full items-start gap-4 border-l-2 py-2 pl-4 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] motion-reduce:transition-none ${on === i ? "border-[#f4d44d]" : "border-[#eceae3]/15 opacity-60 hover:opacity-90"}`}
                  >
                    <Icon rows={ICONS[i]} />
                    <span>
                      <span className="block text-[17px] font-medium leading-6">
                        {n.title}
                      </span>
                      <span className="mt-1 block text-[14px] leading-6 text-[#eceae3]/70">
                        {n.text}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Link
              href="/docs/cli#bring-old-data-in-with-import"
              className={`mt-4 inline-flex min-h-11 items-center gap-2 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${LABEL}`}
            >
              Every import format{" "}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>

          <motion.figure
            initial={calm ? false : { opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
            className="relative -mb-16 self-end shadow-[10px_10px_0_0_#f4d44d] md:-mb-24"
          >
            <div className="relative">
              <Image
                src="/images/product-screens/trace-tree-2.webp"
                alt="A run in Uncoil's trace tree: order-status with its model calls, tool calls and the failed lookup_order step nested under it."
                width={W}
                height={H}
                unoptimized
                className="block h-auto w-full"
              />
              <svg
                aria-hidden="true"
                viewBox={`0 0 ${W} ${H}`}
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 size-full"
              >
                <motion.rect
                  initial={false}
                  animate={{ x: m.x, y: m.y, width: m.w, height: m.h }}
                  transition={
                    calm ? { duration: 0 } : { duration: 0.6, ease: EASE }
                  }
                  fill="none"
                  stroke="#f4d44d"
                  strokeWidth={3}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            </div>
            <figcaption
              className={`border-t-2 border-[#eceae3]/15 bg-[#0c0c0b] px-4 py-2.5 text-[#eceae3]/60 ${LABEL}`}
            >
              A run in the trace tree · demo project
            </figcaption>
          </motion.figure>
        </div>
      </div>
    </section>
  );
}
