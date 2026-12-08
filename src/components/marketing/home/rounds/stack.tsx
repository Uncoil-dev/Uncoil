"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Check, Copy } from "lucide-react";
import { ManualCopy, useCopy } from "../copy-prompt";
import { primary } from "../ui";
import { useCalm } from "../use-calm";
import { EASE } from "./broke-simple";
import { GROUPS, START } from "./stack-data";

/** Pads a sprite to 12 by 12 so each drawing can leave out its empty rows. */
const px = (rows: string[]) => [...rows, ...Array(12 - rows.length).fill("")].map((r) => r.padEnd(12, "."));

const ICONS: Record<string, readonly string[]> = {
  languages: px(["", "...#....#...", "..#....y.#..", ".#.....y..#.", "#.....y....#", ".#...y....#.", "..#..y...#..", "...#y....#.."]),
  gateways: px(["", ".........###", "........#...", ".......#....", "yyyyyy######", ".......#....", "........#...", ".........###"]),
  frameworks: px(["", ".##......##.", ".##......##.", "..#......#..", "...#....#...", "....#..#....", ".....yy.....", ".....yy.....", ".....#......", ".....##.....", ".....##....."]),
  providers: px(["", "...#.#.#.#..", "..########..", ".##......##.", "..#.yyyy.#..", ".##.yyyy.##.", "..#.yyyy.#..", ".##......##.", "..########..", "...#.#.#.#.."]),
  coding: px(["", "############", "#..........#", "#.#........#", "#..#.......#", "#.#..yyyy..#", "#..........#", "############"]),
  alerts: px(["", ".....##.....", "....####....", "...######...", "...######...", "...######...", "..########..", ".##########.", "", ".....yy....."]),
};

/** The panel's own texture: faint wiring that runs at right angles between small solder pads. */
const WIRES = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='264' height='216'><g stroke='%23eceae3' stroke-width='1' fill='none' opacity='0.06'><path d='M0 40.5 H86.5 V128.5 H264'/><path d='M168.5 0 V64.5 H230.5'/><path d='M34.5 216 V170.5 H132.5 V216'/><path d='M206.5 128.5 V182.5 H250'/></g><g stroke='%23eceae3' stroke-width='2' fill='none' opacity='0.14'><path d='M230 58 V71'/><path d='M250 176 V189'/></g></svg>")`,
} as const;

/** Corner ticks on all four corners of the panel. */
function Ticks() {
  const c = "absolute size-4 border-[#eceae3]/60";
  return (
    <span aria-hidden="true">
      <span className={`${c} left-3 top-3 border-l border-t`} />
      <span className={`${c} right-3 top-3 border-r border-t`} />
      <span className={`${c} bottom-3 left-3 border-b border-l`} />
      <span className={`${c} bottom-3 right-3 border-b border-r`} />
    </span>
  );
}

/** Each group sits on a solid plate a shade lighter than the panel, so the wiring passes under it. */
const PLATE = { background: "linear-gradient(rgba(236,234,227,0.05), rgba(236,234,227,0.05)), #090909" } as const;

function Icon({ rows }: { rows: readonly string[] }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-6 shrink-0" shapeRendering="crispEdges">
      {rows.flatMap((row, y) => [...row].map((c, x) => (c === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={c === "y" ? "#f4d44d" : "#eceae3"} />)))}
    </svg>
  );
}

/**
 * Works with your stack. A big dark panel wired like a circuit board holds the heading, one line,
 * and the tools Uncoil traces sorted by kind, each group on its own sub-panel with every name
 * linking to its setup page. Pointing at or tabbing into a group frames it in yellow and dims the
 * rest. A link to all integrations closes the panel, and the two lines that switch tracing on
 * hang out of its bottom edge on a yellow hard shadow.
 */
export function Stack() {
  const calm = useCalm();
  const [on, setOn] = useState<string | null>(null);
  const { done, manual, copy, closeManual } = useCopy();

  return (
    <section className="px-5 pb-40 pt-24 md:px-10 md:pb-52 md:pt-32" aria-labelledby="stack-title">
      <div className="relative mx-auto flow-root w-full max-w-[1360px] bg-[#090909] px-4 pt-14 text-[#eceae3] sm:px-6 md:px-16 md:pt-24">
        <span aria-hidden="true" className="absolute inset-0" style={WIRES} />
        <Ticks />
        <div className="relative">
          <h2 id="stack-title" className="font-pixel text-[clamp(2.6rem,5.8vw,5.75rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Works with your stack.
            <span className="block text-[#eceae3]/40">Two lines to plug in.</span>
          </h2>
          <p className="mt-8 max-w-[52ch] text-lg leading-8 text-[#eceae3]/80 md:mt-10">
            One init call in Python or TypeScript traces every OpenAI and Anthropic call, and anything that speaks OpenTelemetry can send spans straight in. Every name below opens its setup page.
          </p>
        </div>

        <ul className="relative mt-14 grid gap-3 md:mt-20 lg:grid-cols-2" onPointerLeave={() => setOn(null)}>
          {GROUPS.map((g) => {
            const lit = on === g.id;
            return (
              <li
                key={g.id}
                onPointerEnter={() => setOn(g.id)}
                onFocus={() => setOn(g.id)}
                onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOn(null)}
                style={PLATE}
                className={`relative p-5 transition-opacity duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none md:p-7 ${on && !lit ? "opacity-40" : ""}`}
              >
                <span aria-hidden="true" className={`pointer-events-none absolute inset-0 border border-[#f4d44d] transition-opacity duration-300 motion-reduce:transition-none ${lit ? "opacity-100" : "opacity-0"}`} />
                <h3 className="flex items-center gap-3 text-lg font-medium">
                  <Icon rows={ICONS[g.id]} />
                  {g.title}
                </h3>
                <ul className="mt-5 flex flex-wrap gap-2">
                  {g.tools.map((t) => (
                    <li key={t.name}>
                      <Link
                        href={t.href}
                        className="flex min-h-10 items-center gap-2.5 bg-[#eceae3]/[0.07] pl-2 pr-3.5 text-[15px] transition-colors duration-200 hover:bg-[#eceae3]/[0.16] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]"
                      >
                        <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center font-mono text-[10px] font-semibold tracking-[-0.02em] text-[#090909] transition-colors duration-300 motion-reduce:transition-none ${lit ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`}>
                          {t.mark}
                        </span>
                        {t.name}
                      </Link>
                    </li>
                  ))}
                  {g.more && (
                    <li>
                      <Link href={g.more} className="flex min-h-10 items-center px-2 text-[15px] text-[#eceae3]/60 underline decoration-[#eceae3]/30 underline-offset-4 hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
                        and more
                      </Link>
                    </li>
                  )}
                </ul>
              </li>
            );
          })}
        </ul>

        <div className="relative mt-10 flex flex-wrap items-center justify-between gap-x-8 gap-y-6 border-t border-[#eceae3]/15 pt-8 md:mt-12 md:pt-10">
          <Link href="/integrations" className={primary("ink")}>
            See all integrations <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <p className="text-[15px] text-[#eceae3]/70">
            Missing yours?{" "}
            <Link href="/contact" className="text-[#eceae3] underline decoration-[#eceae3]/40 underline-offset-4 hover:decoration-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
              Ask for it
            </Link>
          </p>
        </div>

        <motion.div
          initial={calm ? false : { opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.7, ease: EASE }}
          className="relative -mb-24 mt-14 grid bg-[#eceae3] text-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:-mb-28 md:mt-16 md:grid-cols-2"
        >
          {START.map((s, i) => (
            <div key={s.lang} className={`relative p-4 sm:p-6 md:p-8 ${i ? "border-t-2 border-[#090909] md:border-l-2 md:border-t-0" : ""}`}>
              <p className="flex items-center justify-between gap-4 text-[15px] font-medium">
                {s.lang}
                <button
                  type="button"
                  onClick={() => copy(s.lang, s.code)}
                  aria-label={`Copy the ${s.lang} code`}
                  className="grid size-11 shrink-0 place-items-center hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#090909]"
                >
                  {done === s.lang ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                </button>
              </p>
              <p className="font-mono text-[12px] text-black/55">$ {s.install}</p>
              <pre className="mt-4 whitespace-pre-wrap font-mono text-[12px] leading-7 sm:text-[14px] md:text-[15px]">
                <code>{s.code}</code>
              </pre>
              {manual === s.lang && <ManualCopy text={s.code} onClose={closeManual} className="right-0 top-14" />}
            </div>
          ))}
          <span className="sr-only" role="status">
            {done ? "Code copied" : ""}
          </span>
        </motion.div>
      </div>
    </section>
  );
}
