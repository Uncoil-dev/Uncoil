"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";
import { Corners, EASE } from "./broke-simple";

const COIN = ["............", "....####....", "..##....##..", ".#...yy...#.", ".#..y.....#.", "#....yy....#", "#......y...#", ".#...yy...#.", ".#........#.", "..##....##..", "....####....", "............"];
const LOOP = ["............", "...######...", "..#......#..", ".#........#.", ".#........#.", ".#.....yyyy.", ".#......yy..", "..#.....y...", "...######...", "............", "............", "............"];
const STOP = ["............", "...######...", "..#......#..", ".#........#.", ".#.yyyyyy.#.", ".#.yyyyyy.#.", ".#........#.", "..#......#..", "...######...", "............", "............", "............"];

const NOTES = [
  { icon: COIN, title: "Cost cap", text: "A step that would take the run past its cap is refused before it runs." },
  { icon: LOOP, title: "Loop stop", text: "The same call with the same result three times in a row ends the run." },
  { icon: STOP, title: "Kill switch", text: "Stop one run, one agent or all of them, from code or the API." },
] as const;

/** An example run that keeps asking the same tool the same thing. The stop line is the SDK's own error text. */
const LOG = [
  { step: "01", name: "llm.chat", note: "plan the reply", cost: 0.0031 },
  { step: "02", name: "search_docs", note: '"refund window" · 0 results', cost: 0.0004 },
  { step: "03", name: "llm.chat", note: "try again", cost: 0.0029 },
  { step: "04", name: "search_docs", note: '"refund window" · 0 results', cost: 0.0004 },
  { step: "05", name: "llm.chat", note: "try again", cost: 0.0030 },
  { step: "06", name: "search_docs", note: '"refund window" · 0 results', cost: 0.0004 },
] as const;
const STOPPED = 'Uncoil guard stopped the run (loop_stop): "search_docs" already ran 3 times in a row with the same result.';

/** The panel's own texture: faint meter ticks, short and long, like the scale on a gauge. */
const METER = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='60' height='30'><g stroke='%23eceae3' stroke-width='1' opacity='0.08'><path d='M0.5 0v30M12.5 0v8M24.5 0v8M36.5 0v14M48.5 0v8'/></g></svg>")`,
} as const;

function Icon({ icon }: { icon: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {icon.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#090909"} />)))}
    </svg>
  );
}

/**
 * Spend Guard. A big dark panel scored with faint meter ticks holds the heading, a line and a
 * docs button. Out of its bottom edge hangs one card on a yellow hard shadow: the one line that
 * turns the guard on, and an example run that loops until the guard stops it, line by line.
 */
export function SpendGuard() {
  const calm = useCalm();
  const [shown, setShown] = useState(calm ? LOG.length + 1 : 0);

  useEffect(() => {
    if (calm) return;
    const t = setInterval(() => setShown((n) => (n >= LOG.length + 5 ? 0 : n + 1)), 700);
    return () => clearInterval(t);
  }, [calm]);

  const lines = LOG.slice(0, Math.min(shown, LOG.length));
  const spent = lines.reduce((s, l) => s + l.cost, 0);
  const stopped = shown > LOG.length;

  return (
    <section className="px-5 py-24 md:px-10 md:py-32" aria-labelledby="guard-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-6 pt-16 text-[#eceae3] md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={METER} />
        <Corners />
        <div className="relative grid items-end gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h2 id="guard-title" className="font-pixel text-[clamp(3rem,6.4vw,6.5rem)] leading-[0.88] tracking-[-0.06em] text-balance">
            Stop a looping run before it costs you.
          </h2>
          <div className="lg:pb-3">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">Turn on Spend Guard and the SDK ends a run that loops, repeats itself or passes its cost cap, and tells you why.</p>
            <Link
              href="/docs/spend-guard"
              className="mt-6 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 text-[15px] text-[#090909] shadow-[5px_5px_0_0_#eceae3] transition-transform duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current"
            >
              How Spend Guard works <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>
        <motion.div
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE, delay: 0.1 }}
          className="relative -mb-24 mt-14 grid shadow-[10px_10px_0_0_#f4d44d] md:-mb-28 md:mt-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]"
        >
          <div className="bg-[#eceae3] p-6 text-[#090909] md:p-8">
            <p className="text-[15px] font-medium">One option turns it on</p>
            <pre className="mt-4 overflow-x-auto font-mono text-[13px] leading-7">{`const agent = traceAgent(run, {
  name: "support-agent",
  guard: "safe",
});`}</pre>
            <p className="mt-4 text-[14px] leading-6 text-black/65">&quot;safe&quot; means $5 per run, 100 steps, and a stop after 3 identical repeats.</p>
          </div>
          <div className="min-h-[22rem] bg-[#14161a] p-6 font-mono text-[13px] leading-7 text-[#eceae3]/85 md:p-8" aria-label="An example run stopped by the guard" role="img">
            <p className="flex justify-between font-sans text-[15px] font-medium text-[#eceae3]">
              <span>support-agent · example run</span>
              <span className="font-mono text-[13px] font-normal text-[#eceae3]/60">spent ${spent.toFixed(4)}</span>
            </p>
            <div className="mt-4">
              {lines.map((l) => (
                <p key={l.step} className="grid grid-cols-[2rem_1fr_auto] gap-x-3 sm:grid-cols-[2rem_8rem_1fr_auto]">
                  <span className="text-[#eceae3]/40">{l.step}</span>
                  <span>{l.name}</span>
                  <span className="truncate text-[#eceae3]/55 max-sm:hidden">{l.note}</span>
                  <span className="text-[#eceae3]/55">${l.cost.toFixed(4)}</span>
                </p>
              ))}
              {stopped && (
                <p className="mt-3 border-l-2 border-[#f4d44d] pl-3 text-[#eceae3]">
                  <span className="text-[#eceae3]/40">07</span> refused. {STOPPED}
                </p>
              )}
            </div>
          </div>
        </motion.div>
      </div>
      <ul className="mx-auto mt-32 grid w-full max-w-[1280px] gap-y-6 text-[#090909] md:grid-cols-3 md:px-10">
        {NOTES.map((n) => (
          <li key={n.title} className="grid grid-cols-[2.25rem_1fr] gap-x-3 border-t-2 border-[#090909] px-1 pt-5 md:pr-8">
            <Icon icon={n.icon} />
            <span>
              <span className="block text-lg font-medium">{n.title}</span>
              <span className="mt-0.5 block text-black/70">{n.text}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
