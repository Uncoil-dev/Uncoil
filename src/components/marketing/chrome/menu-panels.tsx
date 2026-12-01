"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { NAV_MENUS } from "@/components/marketing/landing/nav-links";

type MenuName = keyof typeof NAV_MENUS;
const mono = "font-mono uppercase tracking-[0.14em]";
const ringDark = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#f4d44d]";
const ringLight = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-[-2px] focus-visible:outline-[#090909]";

/**
 * Night menu. A line drops from the open tab into the panel and runs down each column; the link
 * under the pointer lights the line down to it. The right side previews that link in large type.
 */
export function PanelTrace({ name, onPick }: { name: MenuName; onPick: () => void }) {
  const line = useRef<HTMLSpanElement>(null);
  const dot = useRef<HTMLSpanElement>(null);
  // Where the open tab sits, so the panel's line can start right under it.
  useLayoutEffect(() => {
    const tab = document.querySelector<HTMLElement>('[aria-controls="site-menu-panel"][aria-expanded="true"]');
    const r = tab?.getBoundingClientRect();
    if (!r || !line.current || !dot.current) return;
    const x = Math.round(r.left + r.width / 2 - Math.max(0, (window.innerWidth - 1440) / 2));
    line.current.style.left = "32px";
    line.current.style.width = `${Math.max(0, x - 32)}px`;
    dot.current.style.left = `${x}px`;
  }, [name]);
  const menu = NAV_MENUS[name];
  const links = menu.links;
  const [at, setAt] = useState(0);
  const half = Math.ceil(links.length / 2);
  const columns = [links.slice(0, half), links.slice(half)];
  const shown = links[at];

  return (
    <div className="relative mx-auto max-w-[1440px] px-8 pb-10 pt-10">
      {/* Root line from the tab across the panel, lit up to the column in use. */}
      <span className="absolute left-8 right-8 top-0 h-px bg-[#eceae3]/15" aria-hidden="true" />
      <span ref={line} className="absolute top-0 h-px bg-[#f4d44d] transition-all duration-500 ease-[cubic-bezier(.16,1,.3,1)]" aria-hidden="true" />
      <span ref={dot} className="absolute top-0 size-[7px] -translate-x-[3px] -translate-y-[3px] bg-[#f4d44d]" aria-hidden="true" />
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.05fr)] gap-10">
        {columns.map((col, c) => (
          <ul key={c} className="relative pl-6" onMouseLeave={() => setAt(0)}>
            <span className="absolute bottom-3 left-0 top-0 w-px bg-[#eceae3]/15" aria-hidden="true" />
            <span
              className="absolute left-0 top-0 w-px bg-[#f4d44d] transition-[height] duration-300 ease-out motion-reduce:transition-none"
              style={{ height: Math.floor(at / half) === c ? `${((at % half) + 0.5) * (100 / col.length)}%` : 0 }}
              aria-hidden="true"
            />
            {col.map(([title, body, href], k) => {
              const j = c * half + k;
              const on = j === at;
              return (
                <li key={href} className="relative">
                  <span className={`absolute -left-6 top-1/2 h-px transition-all duration-300 ${on ? "w-5 bg-[#f4d44d]" : "w-3 bg-[#eceae3]/25"}`} aria-hidden="true" />
                  <Link
                    href={href}
                    data-menu-item
                    onClick={onPick}
                    onMouseEnter={() => setAt(j)}
                    onFocus={() => setAt(j)}
                    className={`group flex flex-col py-3.5 ${ringDark}`}
                  >
                    <span className={`font-pixel text-[26px] leading-8 tracking-[-0.04em] transition-colors ${on ? "text-[#f4d44d]" : "text-[#eceae3]"}`}>{title}</span>
                    <span className="text-[13.5px] leading-5 text-[#eceae3]/55">{body}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ))}
        <Link href={shown[2]} onClick={onPick} className={`group relative flex min-h-[248px] flex-col justify-between overflow-hidden border border-[#eceae3]/15 p-6 hover:border-[#eceae3]/40 ${ringDark}`} tabIndex={-1} aria-hidden="true">
          <span className={`${mono} flex justify-between text-[10px] text-[#eceae3]/45`}>
            <span>
              {name} / <span className="text-[#f4d44d]">0{at + 1}</span>
            </span>
            <span>uncoil.dev{shown[2].startsWith("/") ? shown[2] : ""}</span>
          </span>
          <span key={at} className="animate-[chromeIn_.45s_cubic-bezier(.16,1,.3,1)] font-pixel text-[clamp(44px,4.6vw,68px)] leading-[0.9] tracking-[-0.06em]">
            {shown[0]}
          </span>
          <span className="flex items-end justify-between gap-6">
            <span className="max-w-[260px] text-sm leading-5 text-[#eceae3]/65">{shown[1]}.</span>
            <span className={`${mono} inline-flex shrink-0 items-center gap-2 text-[10px] text-[#f4d44d]`}>
              Open <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </span>
          </span>
        </Link>
      </div>
    </div>
  );
}

/**
 * Morning menu. The panel drops in cream under the black bar. Each page is a big pixel title with
 * its span under it; the span fills yellow when you point at the page.
 */
export function PanelMorning({ name, onPick }: { name: MenuName; onPick: () => void }) {
  const menu = NAV_MENUS[name];
  return (
    <div className="bg-[#eceae3] text-[#090909]">
      <div className="mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_320px] gap-0 px-8">
        <ul className="grid grid-cols-3 border-l border-[#090909]/12">
          {menu.links.map(([title, body, href], j) => (
            <li key={href} className="border-b border-r border-[#090909]/12 [&:nth-last-child(-n+3)]:border-b-0">
              <Link href={href} data-menu-item onClick={onPick} className={`group flex h-full flex-col gap-5 px-6 pb-6 pt-7 hover:bg-[#090909]/[0.03] ${ringLight}`}>
                <span className="relative block h-2" aria-hidden="true">
                  <span className="absolute inset-x-0 top-1/2 h-px bg-[#090909]/12" />
                  <span
                    className="absolute top-0 h-2 bg-[#090909] transition-colors duration-200 group-hover:bg-[#f4d44d] group-hover:outline group-hover:outline-1 group-hover:outline-[#090909]"
                    style={{ left: `${j * 13}%`, width: `${22 + ((j * 7) % 12)}%` }}
                  />
                </span>
                <span>
                  <span className="block font-pixel text-[28px] leading-8 tracking-[-0.04em]">{title}</span>
                  <span className="mt-1 block text-[13.5px] leading-5 text-[#090909]/60">{body}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href={menu.feature.href} onClick={onPick} className={`group my-0 flex flex-col justify-between gap-8 bg-[#090909] p-7 text-[#eceae3] ${ringDark}`}>
          <span className={`${mono} text-[10px] text-[#f4d44d]`}>Start here</span>
          <span>
            <span className="block font-pixel text-[34px] leading-[0.95] tracking-[-0.05em]">{menu.feature.title}</span>
            <span className="mt-3 block text-sm leading-5 text-[#eceae3]/65">{menu.feature.body}</span>
          </span>
          <span className={`${mono} inline-flex items-center gap-2 text-[10px] text-[#f4d44d]`}>
            {menu.feature.label} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </span>
        </Link>
      </div>
    </div>
  );
}
