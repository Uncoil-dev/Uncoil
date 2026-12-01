"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { NAV_MENUS } from "@/components/marketing/landing/nav-links";

type MenuName = keyof typeof NAV_MENUS;
type Props = { name: MenuName; onPick: () => void };
const mono = "font-mono uppercase tracking-[0.14em]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#f4d44d]";
const pad = (n: number) => String(n).padStart(2, "0");

/** Menu 2, Spans: each page is a row with one thin span on the menu's run; the row you point at lights its span. */
export function MenuSpans({ name, onPick }: Props) {
  const menu = NAV_MENUS[name];
  const n = menu.links.length;
  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_300px] gap-12 px-8 pb-9 pt-6">
      <div>
        <p className={`${mono} flex justify-between border-b border-[#eceae3]/15 pb-3 text-[10px] text-[#eceae3]/45`}>
          <span>{name}</span>
          <span>0 ms</span>
        </p>
        <ul>
          {menu.links.map(([title, body, href], j) => (
            <li key={href} className="border-b border-[#eceae3]/10">
              <Link href={href} data-menu-item onClick={onPick} className={`group grid grid-cols-[260px_minmax(0,1fr)] items-center gap-8 py-3 ${ring}`}>
                <span>
                  <span className="block font-pixel text-[22px] leading-7 tracking-[-0.04em] group-hover:text-[#f4d44d]">{title}</span>
                  <span className="block text-[13px] leading-5 text-[#eceae3]/55">{body}</span>
                </span>
                <span className="relative block h-3" aria-hidden="true">
                  <span className="absolute inset-x-0 top-1/2 border-t border-dotted border-[#eceae3]/15" />
                  <span
                    className="absolute top-[3px] h-[6px] bg-[#eceae3]/70 transition-all duration-300 ease-out group-hover:top-0 group-hover:h-3 group-hover:bg-[#f4d44d]"
                    style={{ left: `${(j / n) * 78}%`, width: `${14 + ((j * 5) % 9)}%` }}
                  />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <Feature name={name} onPick={onPick} />
    </div>
  );
}

/** Menu 3, Index: one column of large titles. The one you point at slides right on a yellow line and shows its line of text. */
export function MenuIndex({ name, onPick }: Props) {
  const menu = NAV_MENUS[name];
  const [at, setAt] = useState(0);
  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12 px-8 pb-10 pt-8">
      <ul onMouseLeave={() => setAt(0)}>
        {menu.links.map(([title, , href], j) => (
          <li key={href}>
            <Link href={href} data-menu-item onClick={onPick} onMouseEnter={() => setAt(j)} onFocus={() => setAt(j)} className={`group flex items-center gap-4 py-1 ${ring}`}>
              <span className={`${mono} w-6 text-[10px] ${at === j ? "text-[#f4d44d]" : "text-[#eceae3]/35"}`}>{pad(j + 1)}</span>
              <span className={`h-px bg-[#f4d44d] transition-all duration-300 ease-out ${at === j ? "w-10" : "w-0"}`} aria-hidden="true" />
              <span className={`font-pixel text-[40px] leading-[1.1] tracking-[-0.05em] transition-colors ${at === j ? "text-[#eceae3]" : "text-[#eceae3]/35"}`}>{title}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-col justify-between border-l border-[#eceae3]/15 pl-12">
        <span className={`${mono} text-[10px] text-[#eceae3]/45`}>{name} / {pad(at + 1)}</span>
        <p key={at} className="max-w-md animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)] text-2xl leading-9 text-[#eceae3]/85">{menu.links[at][1]}.</p>
        <Link href={menu.feature.href} onClick={onPick} className={`${mono} inline-flex items-center gap-2 text-[10px] text-[#f4d44d] ${ring}`}>
          {menu.feature.label} <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

/** Menu 4, Grid: six cells on a hairline grid; a yellow line draws along the top of the cell you point at. */
export function MenuGrid({ name, onPick }: Props) {
  const menu = NAV_MENUS[name];
  return (
    <div className="mx-auto max-w-[1440px] px-8 pb-8 pt-6">
      <ul className="grid grid-cols-3 border-l border-t border-[#eceae3]/12">
        {menu.links.map(([title, body, href], j) => (
          <li key={href} className="border-b border-r border-[#eceae3]/12">
            <Link href={href} data-menu-item onClick={onPick} className={`group relative flex h-full min-h-[128px] flex-col justify-between gap-6 p-6 hover:bg-[#eceae3]/[0.03] ${ring}`}>
              <span className="absolute left-0 top-[-1px] h-[2px] w-0 bg-[#f4d44d] transition-all duration-500 ease-[cubic-bezier(.16,1,.3,1)] group-hover:w-full" aria-hidden="true" />
              <span className={`${mono} flex justify-between text-[10px] text-[#eceae3]/40`}>
                <span className="group-hover:text-[#f4d44d]">{pad(j + 1)}</span>
                <ArrowRight className="size-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100 group-hover:text-[#f4d44d]" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-pixel text-[26px] leading-8 tracking-[-0.04em]">{title}</span>
                <span className="mt-1 block text-[13.5px] leading-5 text-[#eceae3]/55">{body}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Menu 5, Live run: the list on the left, and on the right a small run drawn in pixel bars where the page you point at is the lit step. */
export function MenuRun({ name, onPick }: Props) {
  const menu = NAV_MENUS[name];
  const [at, setAt] = useState(0);
  const n = menu.links.length;
  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-12 px-8 pb-10 pt-8">
      <ul className="grid content-start" onMouseLeave={() => setAt(0)}>
        {menu.links.map(([title, body, href], j) => (
          <li key={href}>
            <Link href={href} data-menu-item onClick={onPick} onMouseEnter={() => setAt(j)} onFocus={() => setAt(j)} className={`flex items-baseline gap-4 py-2 ${ring}`}>
              <span className={`${mono} text-[10px] ${at === j ? "text-[#f4d44d]" : "text-[#eceae3]/35"}`}>{pad(j + 1)}</span>
              <span>
                <span className={`block font-pixel text-[22px] leading-7 tracking-[-0.04em] ${at === j ? "text-[#eceae3]" : "text-[#eceae3]/70"}`}>{title}</span>
                <span className="block text-[13px] text-[#eceae3]/45">{body}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-col border border-[#eceae3]/15">
        <p className={`${mono} flex justify-between border-b border-[#eceae3]/15 px-5 py-3 text-[10px] text-[#eceae3]/45`}>
          <span>
            run · {name.toLowerCase()} · step <span className="text-[#f4d44d]">{pad(at + 1)}</span>
          </span>
          <span>{120 + at * 64} ms</span>
        </p>
        <div className="grid flex-1 content-center gap-3 px-5 py-6" aria-hidden="true">
          {menu.links.map(([title], j) => (
            <div key={title} className="grid grid-cols-[120px_minmax(0,1fr)] items-center gap-4">
              <span className={`${mono} truncate text-[10px] ${at === j ? "text-[#f4d44d]" : "text-[#eceae3]/35"}`}>{title}</span>
              <span className="relative h-3">
                <span
                  className={`absolute top-0 h-3 transition-colors duration-300 ${at === j ? "bg-[#f4d44d]" : j < at ? "bg-[#eceae3]/60" : "bg-[#eceae3]/15"}`}
                  style={{ left: `${(j / n) * 70}%`, width: `${18 + ((j * 7) % 14)}%`, backgroundImage: at === j ? undefined : "repeating-linear-gradient(90deg,transparent 0 3px,#090909 3px 4px)" }}
                />
              </span>
            </div>
          ))}
        </div>
        <p className="border-t border-[#eceae3]/15 px-5 py-4 text-sm text-[#eceae3]/65">{menu.links[at][1]}.</p>
      </div>
    </div>
  );
}

function Feature({ name, onPick }: Props) {
  const f = NAV_MENUS[name].feature;
  return (
    <Link href={f.href} onClick={onPick} className={`group flex flex-col justify-between gap-6 border-l border-[#eceae3]/15 pl-8 ${ring}`}>
      <span className={`${mono} text-[10px] text-[#eceae3]/45`}>Start here</span>
      <span>
        <span className="block font-pixel text-[30px] leading-[1] tracking-[-0.05em]">{f.title}</span>
        <span className="mt-3 block text-sm leading-5 text-[#eceae3]/60">{f.body}</span>
      </span>
      <span className={`${mono} inline-flex items-center gap-2 text-[10px] text-[#f4d44d]`}>
        {f.label} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </span>
    </Link>
  );
}
