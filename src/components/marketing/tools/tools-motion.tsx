"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { EASE } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { ToolGlyph } from "./tool-glyph";
import type { ToolIcon } from "./tool-icons";

export type Tile = { slug: string; href: string; name: string; blurb: string; group: string; icon: ToolIcon };
export type Shelf = { group: string; line: string; count: number };

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-[#090909]";

/** One tool on the shelf: its pixel icon, its name and one line. The whole tile is the link. */
export function ToolTile({ tile, state = "idle" }: { tile: Tile; state?: "idle" | "on" | "off" }) {
  return (
    <Link
      href={tile.href}
      className={`group relative flex h-full flex-col border-2 border-[#090909] bg-[#eceae3] p-4 text-[#090909] transition-[transform,box-shadow,opacity] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[5px_5px_0_0_#090909] ${ring} ${state === "off" ? "opacity-35" : ""}`}
    >
      {state === "on" && <span aria-hidden="true" className="pointer-events-none absolute -inset-[6px] border-2 border-[#f4d44d]" />}
      <ToolGlyph icon={tile.icon} className="size-9" />
      <span className="mt-3 block font-pixel text-[1.3rem] leading-[0.95] tracking-[-0.05em]">{tile.name}</span>
      <span className="mt-2 hidden text-sm leading-5 text-[#090909]/70 sm:block">{tile.blurb}</span>
    </Link>
  );
}

/**
 * Which tool solves my problem: the four problems on the left, every tool on the right. Picking a
 * problem frames its tools in yellow and dims the rest; every tile stays a link at all times, so
 * the shelf never changes height. Tiles settle in once on load.
 */
export function ToolShelf({ shelves, tiles }: { shelves: readonly Shelf[]; tiles: readonly Tile[] }) {
  const calm = useCalm();
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,19rem)_1fr] lg:gap-12">
      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/60" id="shelf-pick">Start with the problem</p>
        <ul aria-labelledby="shelf-pick" className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-1">
          {shelves.map((s) => {
            const on = picked === s.group;
            return (
              <li key={s.group}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked(on ? null : s.group)}
                  className={`flex min-h-12 w-full items-center justify-between gap-3 border-2 border-[#090909] px-4 py-3 text-left transition-colors ${ring} ${on ? "bg-[#090909] text-[#eceae3]" : "bg-transparent hover:bg-[#090909]/[0.06]"}`}
                >
                  <span className="font-pixel text-lg leading-none tracking-[-0.04em] md:text-xl">{s.line}</span>
                  <span className={`font-mono text-[10px] uppercase tracking-[0.16em] ${on ? "text-[#f4d44d]" : "text-[#090909]/55"}`}>{s.count}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <ul aria-label="Free tools" className="grid grid-cols-2 gap-4 xl:grid-cols-4 sm:grid-cols-3">
        {tiles.map((t, i) => (
          <motion.li
            key={t.slug}
            initial={calm ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15 + i * 0.035, ease: EASE }}
          >
            <ToolTile tile={t} state={picked === null ? "idle" : picked === t.group ? "on" : "off"} />
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

/** Rises once into place when it first scrolls into view, then holds. */
export function RiseOnce({ children, className = "" }: { children: ReactNode; className?: string }) {
  const calm = useCalm();
  return (
    <motion.div
      className={className}
      initial={calm ? false : { opacity: 0, y: 48 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: 0.9, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
