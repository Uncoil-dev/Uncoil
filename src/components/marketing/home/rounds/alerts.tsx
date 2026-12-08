"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";

const SRC = "/images/product-screens/alerts-2.webp";

const RULE = ["............", "############", "#..........#", "#.yyy.####.#", "#..........#", "#.##.yyyy..#", "#..........#", "#.yy.###...#", "#..........#", "############", "............", "............"];
const SEND = ["............", "...........#", ".........##.", ".......##.#.", ".....##..#..", "...##...#...", ".##yyyy#....", "...##..#....", ".....#.#....", "......##....", ".......#....", "............"];
const BELL = [".....##.....", "....####....", "...#....#...", "..#......#..", "..#......#..", "..#......#..", ".#........#.", "############", "............", ".....yy.....", "............", "............"];

/** Each note and where it sits on the alerts screen (2000 x 952), in percent of it. */
const NOTES = [
  { icon: RULE, title: "Rules in plain words", text: "Error rate, slow answers, a tool failing or daily spend, over a window you pick.", spot: { left: 22.9, top: 22.4, width: 43.6, height: 23.6 } },
  { icon: SEND, title: "Sent where you look", text: "Slack, email or a webhook, per rule.", spot: { left: 66.4, top: 22.4, width: 20, height: 23.6 } },
  { icon: BELL, title: "Once, then back to normal", text: "One message when it starts and one when it clears, not one per run.", spot: { left: 17.8, top: 59.6, width: 36, height: 17.4 } },
] as const;

/** The panel's own texture: faint pulse lines, flat with one spike, like a monitor trace. */
const PULSE = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='40'><path d='M0 26 H62 L68 26 L72 10 L77 34 L81 26 H160' fill='none' stroke='%23eceae3' stroke-width='1.2' opacity='0.08'/></svg>")`,
} as const;

function Icon({ icon, on = "cream" }: { icon: readonly string[]; on?: "cream" | "ink" }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : on === "cream" ? "#090909" : "#eceae3"} />)))}
    </svg>
  );
}

/** What the Slack message for that rule looks like, in the words the product sends. */
function Message() {
  return (
    <div className="w-[min(100%,25rem)] bg-[#eceae3] p-5 text-[#090909] shadow-[8px_8px_0_0_#090909]">
      <p className="text-[13px] text-black/55">#support-ops</p>
      <div className="mt-3 grid grid-cols-[1.75rem_1fr] gap-x-3">
        <Icon icon={BELL} />
        <div>
          <p className="text-[15px] font-medium">Alert: Error rate above 8%</p>
          <p className="mt-1 text-[15px] text-black/75">9.4% of runs failed in production.</p>
          <span className="mt-3 inline-block border border-[#090909] px-3 py-1 text-[13px]">Open in Uncoil</span>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-[1.75rem_1fr] gap-x-3 border-t border-black/15 pt-4">
        <span aria-hidden="true" className="mt-1.5 size-2.5 bg-[#090909]" />
        <p className="text-[15px] font-medium">Back to normal: Error rate above 8%</p>
      </div>
    </div>
  );
}

/**
 * Alerts. A big dark panel lined with faint pulse traces holds the heading, a line and a button;
 * the real alerts page hangs out of its bottom edge on a yellow hard shadow, with the Slack message
 * one rule sends set over its corner. Three notes take turns and frame their part of the page.
 */
export function Alerts() {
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
    <section className="px-5 py-24 md:px-10 md:py-32" aria-labelledby="alerts-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={PULSE} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="alerts-title" className="font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.88] tracking-[-0.06em] text-balance">
            Hear about it before your users do.
          </h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">Set a rule once. Uncoil watches every run and tells you when something goes wrong, and again when it is fixed.</p>
            <Link
              href="/demo/project"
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
          className="relative -mb-24 mt-14 md:-mb-32 md:mt-20"
        >
          <div className="relative aspect-[2000/780] overflow-hidden shadow-[10px_10px_0_0_#f4d44d]">
            <div className="relative">
              <Image src={SRC} alt="The alerts page: four rules with their condition, where each one sends, and recent alerts with when they fired and when they were resolved." width={2000} height={952} sizes="(min-width: 1360px) 1230px, 100vw" className="block h-auto w-full" />
              <motion.span
                aria-hidden="true"
                initial={false}
                animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
                transition={{ duration: 0.6, ease: EASE }}
                className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.5)]"
              />
            </div>
          </div>
          <div className="relative mt-6 flex justify-end md:absolute md:-bottom-14 md:right-8 md:mt-0">
            <Message />
          </div>
        </motion.div>
      </div>
      <ol className="mx-auto mt-32 grid w-full max-w-[1280px] text-[#090909] md:mt-56 md:grid-cols-3 md:px-10" onMouseLeave={() => setHeld(false)}>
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
