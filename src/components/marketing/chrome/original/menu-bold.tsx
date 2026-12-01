"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import type { TakeProps } from "./menu-takes";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const art = "[image-rendering:pixelated]";
const wrap = "relative mx-auto max-w-[1440px] px-8";

/** Words: the six pages set as one huge line of type. Nothing else on screen. */
function Words({ menu, onPick }: TakeProps) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <div className={`${wrap} pb-8 pt-12`} onMouseLeave={() => setAt(null)}>
      <ul className="flex flex-wrap items-baseline gap-y-2 font-pixel text-[clamp(3rem,6.4vw,6.25rem)] leading-none tracking-[-0.06em]">
        {menu.links.map(([t, , href], i) => (
          <li key={href} className="flex items-baseline">
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`transition-colors duration-200 ${at === null ? "text-[#eceae3]" : at === i ? "text-[#f4d44d]" : "text-[#eceae3]/20"}`}>
              {t}
            </Link>
            {i < menu.links.length - 1 && <span className="mx-[0.3em] text-[#f4d44d]" aria-hidden="true">/</span>}
          </li>
        ))}
      </ul>
      <p className={`mt-10 flex items-center gap-3 border-t border-white/15 pt-5 text-white/55 ${mono}`}>
        <span className="size-1.5 bg-[#f4d44d]" aria-hidden="true" />
        {at === null ? menu.feature.body : menu.links[at][1]}
      </p>
    </div>
  );
}

const BARS = [
  [0, 30],
  [9, 36],
  [26, 30],
  [41, 34],
  [58, 28],
  [70, 30],
] as const;

/** Waterfall: the pages drawn like the steps of a run in the trace view, each one starting where the last one left off. */
function Waterfall({ name, menu, onPick }: TakeProps) {
  return (
    <div className={`${wrap} pb-9 pt-7`}>
      <div className={`flex justify-between border-b border-white/15 pb-3 text-white/35 ${mono}`} aria-hidden="true">
        <span className="text-white/60">run · {name.toLowerCase()}</span>
        {["step 1", "step 2", "step 3", "step 4", "step 5", "step 6"].map((s) => (
          <span key={s}>{s}</span>
        ))}
        <span>done</span>
      </div>
      <ul className="relative mt-4 grid gap-2 bg-[linear-gradient(to_right,rgba(255,255,255,0.06)_1px,transparent_1px)] bg-[length:12.5%_100%]">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} style={{ paddingLeft: `${BARS[i][0]}%` }}>
            <Link href={href} onClick={onPick} className="group flex items-center gap-5">
              <span className="flex h-12 shrink-0 items-center justify-between gap-6 bg-[#eceae3]/10 px-4 transition-colors duration-200 group-hover:bg-[#f4d44d] group-focus-visible:bg-[#f4d44d]" style={{ width: `${(BARS[i][1] / (100 - BARS[i][0])) * 100}%` }}>
                <span className="font-pixel text-2xl tracking-[-0.05em] group-hover:text-[#090909] group-focus-visible:text-[#090909]">{t}</span>
                <ArrowRight className="size-4 -translate-x-2 text-[#090909] opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" aria-hidden="true" />
              </span>
              <span className="truncate text-sm text-white/45 group-hover:text-white">{b}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const ART = ["hero-graph", "span-anatomy", "checkout-gate", "logs-wall", "capture-streams", "map-flat", "uc-support", "uc-research", "uc-automation", "uc-tools", "cost-city", "pricing-stairs", "uc-coding", "uc-mcp", "uc-rag", "uc-multi-agent", "uc-browser", "uc-documents", "globe-orbits", "uc-release", "failure-shatter", "uc-cost-control", "uc-voice", "uc-chatbot"];

/** Gallery: six tall pictures side by side, one per page. The one you point at lights up. */
function Gallery({ index, menu, onPick }: TakeProps) {
  return (
    <ul className="grid grid-cols-6 gap-px bg-white/15">
      {menu.links.map(([t, b, href], i) => (
        <li key={href} className="bg-[#090909]">
          <Link href={href} onClick={onPick} className="group relative flex h-[340px] flex-col justify-between overflow-hidden p-5">
            <Image src={`/images/landing/${ART[(index * 6 + i) % ART.length]}.png`} alt="" fill unoptimized sizes="17vw" className={`object-cover opacity-35 grayscale transition-all duration-500 group-hover:scale-110 group-hover:opacity-90 group-hover:grayscale-0 group-focus-visible:opacity-90 ${art}`} />
            <span className="absolute inset-0 bg-[linear-gradient(to_top,#090909_8%,rgba(9,9,9,0)_60%)]" aria-hidden="true" />
            <span className={`relative text-[#f4d44d] ${mono}`}>0{i + 1}</span>
            <span className="relative">
              <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{t}</span>
              <span className="mt-2 block text-[13px] leading-5 text-white/60">{b}</span>
            </span>
            <span className="absolute inset-x-0 bottom-0 h-1 origin-left scale-x-0 bg-[#f4d44d] transition-transform duration-300 group-hover:scale-x-100 group-focus-visible:scale-x-100" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Terminal: the menu as a command line. Plain rows of text, and the row you point at flips to cream. */
function Terminal({ name, menu, onPick }: TakeProps) {
  const [at, setAt] = useState<number | null>(null);
  const slug = (at === null ? "" : menu.links[at][0]).toLowerCase().replace(/ /g, "-");
  return (
    <div className="font-mono text-[15px]" onMouseLeave={() => setAt(null)}>
      <p className={`${wrap} pb-3 pt-7 text-white/40`}>
        <span className="text-[#f4d44d]">~/uncoil/{name.toLowerCase()}</span> $ ls
      </p>
      <ul>
        {menu.links.map(([t, b, href], i) => (
          <li key={href}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group block hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909]">
              <span className={`${wrap} grid grid-cols-[3rem_15rem_1fr_auto] items-center py-2.5`}>
                <span className="text-[#f4d44d] group-hover:text-[#090909] group-focus-visible:text-[#090909]">0{i + 1}</span>
                <span>{t.toLowerCase().replace(/ /g, "-")}</span>
                <span className="text-white/45 group-hover:text-[#090909]/70 group-focus-visible:text-[#090909]/70">{b}</span>
                <span className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">open ↵</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className={`${wrap} pb-7 pt-4`}>
        <span className="text-[#f4d44d]">$</span> open {slug}
        <span className="ml-0.5 inline-block h-[1.1em] w-[0.6em] translate-y-[0.2em] animate-[chromeBlink_1s_steps(1)_infinite] bg-[#f4d44d] motion-reduce:animate-none" aria-hidden="true" />
      </p>
    </div>
  );
}

const ROWS = [16, 50, 84];

/** Map: the pages as stops on a small map. Point at one and the route to it lights up from the start. */
function Map({ name, menu, onPick }: TakeProps) {
  const [at, setAt] = useState<number | null>(null);
  const lit = (i: number) => at !== null && (at === i || at === i + 3);
  return (
    <div className={`${wrap} py-6`} onMouseLeave={() => setAt(null)}>
      <div className="relative h-[330px]">
        <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
          {ROWS.map((y, r) => (
            <g key={y}>
              <path d={`M8 50 H15 V${y} H27`} stroke={lit(r) ? "#f4d44d" : "rgba(236,234,227,0.2)"} strokeWidth={lit(r) ? 2 : 1} vectorEffect="non-scaling-stroke" className="transition-[stroke] duration-200" />
              <path d={`M27 ${y} H63`} stroke={at === r + 3 ? "#f4d44d" : "rgba(236,234,227,0.2)"} strokeWidth={at === r + 3 ? 2 : 1} strokeDasharray={at === r + 3 ? undefined : "1 1.2"} vectorEffect="non-scaling-stroke" className="transition-[stroke] duration-200" />
            </g>
          ))}
        </svg>
        <p className="absolute left-0 top-1/2 flex -translate-y-1/2 items-center gap-3 bg-[#090909] pr-3">
          <span className={`size-3 ${at === null ? "bg-[#eceae3]" : "bg-[#f4d44d] shadow-[0_0_14px_#f4d44d]"}`} aria-hidden="true" />
          <span className={`text-white/60 ${mono}`}>{name}</span>
        </p>
        {menu.links.map(([t, b, href], i) => {
          const on = at === i || (i < 3 && at === i + 3);
          return (
            <Link key={href} href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group absolute flex -translate-y-1/2 items-center gap-4 bg-[#090909] py-2 pr-4" style={{ left: i < 3 ? "27%" : "63%", top: `${ROWS[i % 3]}%` }}>
              <span className={`size-3 shrink-0 border transition-colors ${on ? "border-[#f4d44d] bg-[#f4d44d]" : "border-[#eceae3]/60 bg-[#090909]"}`} aria-hidden="true" />
              <span>
                <span className={`block font-pixel text-[1.75rem] leading-none tracking-[-0.05em] transition-colors ${at === i ? "text-[#f4d44d]" : ""}`}>{t}</span>
                <span className="mt-1.5 block text-[13px] text-white/50 group-hover:text-white/80">{b}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export const MENU_BOLD = [Words, Waterfall, Gallery, Terminal, Map];
