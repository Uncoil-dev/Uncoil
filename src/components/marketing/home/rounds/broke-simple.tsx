"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";

// The core promise, said plainly: a heading, one line of text, three short notes and the real
// trace view, large, on a dark panel that runs off the right edge of the page.
// The picture is the failed order-status run from the demo project (2000 x 958).

// 12x12 pixel icons in the homepage's two-colour sprite style: "#" ink, "y" yellow.
const STEP = ["............", ".####.......", ".#..#.......", ".####.......", "..#.........", "..#..####...", "..###.#.#...", "..#..####...", "..#.........", "..#..yyyy...", "..###yyyy...", ".....yyyy..."];
const ERROR = [".....##.....", ".....##.....", "....#..#....", "....#yy#....", "...#.yy.#...", "...#.yy.#...", "..#..yy..#..", "..#......#..", ".#...yy...#.", ".#...yy...#.", "############", "............"];
const INPUT = ["............", "..##....##..", ".#........#.", ".#........#.", ".#..yyyy..#.", "#...yyyy...#", ".#........#.", ".#..yy....#.", ".#........#.", "..##....##..", "............", "............"];

export function Pixels({ icon }: { icon: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) =>
        [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#090909"} />)),
      )}
    </svg>
  );
}

export const NOTES = [
  { icon: STEP, title: "The step", text: "lookup_order, step 4 of 5, is marked failed." },
  { icon: ERROR, title: "The error", text: "Order ORD-69446 was not found for this customer." },
  { icon: INPUT, title: "The input", text: "The order id the model passed belongs to someone else." },
];

/** Small corner ticks on the dark panel, like a drafting frame. */
export function Corners() {
  const c = "absolute size-4 border-[#eceae3]/60";
  return (
    <span aria-hidden="true">
      <span className={`${c} left-3 top-3 border-l border-t`} />
      <span className={`${c} right-3 top-3 border-r border-t lg:hidden`} />
      <span className={`${c} bottom-3 left-3 border-b border-l`} />
      <span className={`${c} bottom-3 right-3 border-b border-r lg:hidden`} />
    </span>
  );
}

/** Rows of short cream dashes, the panel's texture. */
export const DASHES = { backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='64' height='14'><g fill='%23eceae3'><rect x='0' y='0' width='22' height='2' opacity='0.14'/><rect x='30' y='0' width='10' height='2' opacity='0.1'/><rect x='12' y='7' width='34' height='2' opacity='0.08'/></g></svg>")` } as const;

export const EASE = [0.23, 1, 0.32, 1] as const;

/** Where each note sits on the trace picture, in percent of the picture. */
const SPOTS = [
  { left: 0, top: 64.5, width: 53, height: 9 },
  { left: 54.5, top: 38, width: 44, height: 24.5 },
  { left: 54.5, top: 65, width: 44, height: 22 },
];

export function BrokeSimple() {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const calm = useCalm();

  // The notes take turns; each one moves the yellow frame to its part of the trace.
  useEffect(() => {
    if (held || calm) return;
    const t = setInterval(() => setOn((i) => (i + 1) % NOTES.length), 3200);
    return () => clearInterval(t);
  }, [held, calm]);

  const spot = SPOTS[on];
  return (
    <section className="overflow-x-clip py-24 text-[#090909] md:py-32">
      <div className="mx-auto grid w-full max-w-[1280px] items-center gap-12 px-5 md:px-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 className="max-w-[12ch] font-pixel text-[clamp(3rem,5.6vw,5.5rem)] leading-[0.86] tracking-[-0.06em] text-balance">
            See which step broke, and why.
          </h2>
          <p className="mt-6 max-w-[44ch] text-lg leading-8 text-black/75">
            When an agent run fails, Uncoil opens it on the step that broke, with the error and the input that caused it.
          </p>
          <ol className="mt-10 grid" onMouseLeave={() => setHeld(false)}>
            {NOTES.map((n, i) => (
              <li key={n.title} className="border-t border-[#090909]/20 last:border-b">
                <button
                  type="button"
                  aria-pressed={on === i}
                  onMouseEnter={() => { setOn(i); setHeld(true); }}
                  onFocus={() => { setOn(i); setHeld(true); }}
                  onClick={() => { setOn(i); setHeld(true); }}
                  className={`relative grid w-full grid-cols-[2.25rem_1fr] gap-x-3 py-4 pl-4 text-left transition-opacity duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] ${on === i ? "" : "opacity-45"}`}
                >
                  {on === i && <motion.span layoutId="broke-note" aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-[#090909]" transition={{ duration: 0.45, ease: EASE }} />}
                  <Pixels icon={n.icon} />
                  <span>
                    <span className="block font-medium">{n.title}</span>
                    <span className="mt-0.5 block text-black/70">{n.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <Link
            href="/demo/project"
            className="mt-10 inline-flex min-h-12 items-center gap-2 bg-[#090909] px-6 text-[15px] text-[#eceae3] shadow-[5px_5px_0_0_#f4d44d] transition-[transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]"
          >
            Open the demo <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        <motion.figure
          initial={{ opacity: 0, x: 40 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.8, ease: EASE }}
          className="relative mb-24 bg-[#090909] py-12 pl-10 lg:-mr-[max(2.5rem,calc((100vw-1280px)/2+2.5rem))] lg:py-20 lg:pl-16"
        >
          <span aria-hidden="true" className="absolute inset-0" style={DASHES} />
          <Corners />
          <div className="relative w-[106%] overflow-hidden border border-[#eceae3]/20 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.6)]">
            <Image
              src="/images/product-screens/trace-2.webp"
              alt="The trace view of a failed order-status run, opened on step 4, lookup_order, with its ValidationError and the input that caused it."
              width={2000}
              height={958}
              sizes="(min-width: 1024px) 80vw, 130vw"
              className="block h-auto w-full"
            />
            {/* The yellow frame: it sits on whichever part the active note is about. */}
            <motion.span
              aria-hidden="true"
              initial={false}
              animate={{ left: `${spot.left}%`, top: `${spot.top}%`, width: `${spot.width}%`, height: `${spot.height}%` }}
              transition={{ duration: 0.6, ease: EASE }}
              className="absolute border-2 border-[#f4d44d] shadow-[0_0_0_9999px_rgba(9,9,9,0.45)]"
            />
          </div>
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.5, ease: EASE, delay: 0.8 }}
            className="absolute -bottom-20 left-6 w-[min(380px,80%)] border border-[#090909] bg-[#eceae3] p-5 text-[#090909] shadow-[6px_6px_0_0_#090909] lg:left-10"
          >
            <p className="flex items-center justify-between gap-4 text-sm">
              <span className="font-medium">Why the run failed</span>
              <span className="font-mono text-xs text-black/60">step 4 of 5</span>
            </p>
            <p className="mt-3 font-mono text-[13px]">lookup_order · ValidationError</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-t border-[#090909]/20 pt-3 font-mono text-xs">
              <dt className="text-black/55">order_id</dt>
              <dd>ORD-69446</dd>
              <dt className="text-black/55">customer_id</dt>
              <dd>cust_97s1d</dd>
            </dl>
            <p className="mt-3 text-sm leading-6">The order id belongs to another customer, so the lookup found nothing.</p>
          </motion.div>
        </motion.figure>
      </div>
    </section>
  );
}
