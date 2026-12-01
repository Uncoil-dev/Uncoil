"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { DitherEmber } from "@/components/marketing/landing/dither-ember";
import { Tick, TraceRow, TraceSpine } from "./trace-spine";

export type Menu = {
  img: string;
  feature: { title: string; body: string; href: string; label: string };
  links: readonly (readonly [string, string, string])[];
};
export type TakeProps = { name: string; index: number; menu: Menu; onPick: () => void; tabLeft: number; menus?: Record<string, Menu> };

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const art = "[image-rendering:pixelated]";
const wrap = "relative mx-auto max-w-[1440px] px-8";

function Head({ name, right }: { name: string; right: string }) {
  return (
    <div className={`flex items-center justify-between border-b border-white/15 px-5 py-3 text-white/45 ${mono}`}>
      <span className="flex items-center gap-2">
        <span className="size-1.5 animate-pulse bg-[#f4d44d]" aria-hidden="true" />
        trace · uncoil.dev/{name.toLowerCase()}
      </span>
      <span>{right}</span>
    </div>
  );
}

function FeatureLink({ menu, onPick, className = "" }: { menu: Menu; onPick: () => void; className?: string }) {
  return (
    <Link href={menu.feature.href} onClick={onPick} className={`group inline-flex items-center gap-2 text-[#f4d44d] hover:text-white ${mono} ${className}`}>
      {menu.feature.label} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </Link>
  );
}

/** Take 1: one line. The six pages sit on a single trace line; the one under the pointer explains itself below. */
function OneLine({ name, menu, onPick }: TakeProps) {
  const [at, setAt] = useState<number | null>(null);
  return (
    <>
      <DitherEmber className="!opacity-20" />
      <div className={`${wrap} pb-7 pt-10`} onMouseLeave={() => setAt(null)}>
        <TraceRow count={menu.links.length} at={at}>
          {(i) => (
            <Link href={menu.links[i][2]} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group block pb-8 pr-4 pt-4">
              <span className={`block text-[#f4d44d] ${mono}`}>0{i + 1}</span>
              <span className={`mt-2 block font-pixel text-[clamp(1.5rem,2.2vw,2rem)] leading-none tracking-[-0.05em] transition-colors ${at === null || at === i ? "text-[#eceae3]" : "text-[#eceae3]/40"} group-hover:text-[#f4d44d]`}>{menu.links[i][0]}</span>
            </Link>
          )}
        </TraceRow>
        <div className={`flex items-center justify-between gap-8 border-t border-white/15 pt-5 ${mono}`}>
          <span className="flex items-center gap-2 text-white/55">
            <span className="size-1.5 animate-pulse bg-[#f4d44d]" aria-hidden="true" />
            {at === null ? `${name} · ${menu.feature.body}` : menu.links[at][1]}
          </span>
          <FeatureLink menu={menu} onPick={onPick} />
        </div>
      </div>
    </>
  );
}

/** Take 2: names only on one trace, and the picture on the right tells you about the one you point at. */
function Spotlight({ name, menu, onPick }: TakeProps) {
  const [at, setAt] = useState<number | null>(null);
  const title = at === null ? menu.feature.title : menu.links[at][0];
  const body = at === null ? menu.feature.body : menu.links[at][1];
  return (
    <>
      <DitherEmber className="!opacity-20" />
      <div className={`${wrap} grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-12 py-10`} onMouseLeave={() => setAt(null)}>
        <div>
          <p className={`mb-6 text-white/45 ${mono}`}>
            <span className="text-[#f4d44d]">trace</span> · uncoil.dev/{name.toLowerCase()}
          </p>
          <TraceSpine>
            {(reach) => (
              <ul className="grid pt-2">
                {menu.links.map(([t, , href], i) => (
                  <li key={href} onMouseEnter={(e) => { reach(e); setAt(i); }} onFocus={(e) => { reach(e); setAt(i); }}>
                    <Link href={href} onClick={onPick} className="group flex items-center py-1.5">
                      <Tick className="mr-4" />
                      <span className={`mr-3 text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                      <span className={`font-pixel text-[2rem] leading-tight tracking-[-0.05em] transition-colors ${at === null || at === i ? "text-[#eceae3]" : "text-[#eceae3]/40"} group-hover:text-[#f4d44d]`}>{t}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </TraceSpine>
        </div>
        <div className="relative min-h-[300px] overflow-hidden">
          <Image src={menu.img} alt="" fill unoptimized sizes="50vw" className={`object-cover opacity-80 ${art}`} />
          <div className="absolute inset-0 bg-[linear-gradient(to_top,#090909_0%,rgba(9,9,9,0.75)_38%,rgba(9,9,9,0)_80%),linear-gradient(to_right,#090909_0%,rgba(9,9,9,0)_22%)]" />
          <div key={title} className="absolute inset-x-0 bottom-0 animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both] p-6">
            <p className="font-pixel text-4xl tracking-[-0.05em]">{title}</p>
            <p className="mt-2 max-w-md text-[15px] text-white/65">{body}</p>
          </div>
        </div>
      </div>
    </>
  );
}

/** Take 3: a small box that hangs from the tab, so the yellow line under the tab drops straight into it. */
function Drop({ name, menu, onPick, tabLeft }: TakeProps) {
  return (
    <div className="relative mx-auto max-w-[1440px] pb-6">
      <div className="relative w-[360px] overflow-hidden border border-t-0 border-white/15 bg-[#090909]" style={{ marginLeft: Math.max(0, tabLeft) }}>
        <DitherEmber className="!opacity-15" />
        <div className="relative">
          <TraceSpine className="ml-6 mt-7 pb-2">
            {(reach) => (
              <ul className="grid pt-2">
                {menu.links.map(([t, b, href]) => (
                  <li key={href} onMouseEnter={reach} onFocus={reach}>
                    <Link href={href} onClick={onPick} className="group flex items-start py-2.5 pr-5">
                      <Tick className="mt-3" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-pixel text-xl tracking-[-0.05em] transition-colors group-hover:text-[#f4d44d]">{t}</span>
                        <span className="block text-[13px] text-white/45 group-hover:text-white/70">{b}</span>
                      </span>
                      <ArrowUpRight className="mt-1.5 size-3.5 shrink-0 text-[#f4d44d] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </TraceSpine>
          <div className="mt-3 flex items-center justify-between border-t border-white/15 px-6 py-4">
            <span className={`text-white/40 ${mono}`}>{name}</span>
            <FeatureLink menu={menu} onPick={onPick} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Take 4: no boxes. A big headline on the left, the six pages on two traces on the right, and the glow behind it all. */
function Open({ name, index, menu, onPick }: TakeProps) {
  return (
    <>
      <DitherEmber className="!opacity-20" />
      <div className={`${wrap} grid grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-16 pb-12 pt-11`}>
        <div className="flex flex-col justify-between gap-10">
          <div>
            <p className={`text-white/45 ${mono}`}>
              <span className="text-[#f4d44d]">0{index + 1}</span> / {name}
            </p>
            <p className="mt-5 font-pixel text-[clamp(2.25rem,3.6vw,3.5rem)] leading-[0.92] tracking-[-0.06em]">{menu.feature.title}</p>
            <p className="mt-4 max-w-sm text-[15px] leading-6 text-white/60">{menu.feature.body}</p>
          </div>
          <FeatureLink menu={menu} onPick={onPick} />
        </div>
        <div className="relative grid grid-cols-2 gap-x-10 pt-px">
          <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/20" aria-hidden="true" />
          {[menu.links.slice(0, 3), menu.links.slice(3)].map((col, c) => (
            <TraceSpine key={c}>
              {(reach) => (
                <ul className="grid gap-1 pt-3">
                  {col.map(([t, b, href]) => (
                    <li key={href} onMouseEnter={reach} onFocus={reach}>
                      <Link href={href} onClick={onPick} className="group flex items-start py-3">
                        <Tick className="mt-3.5" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-pixel text-[1.75rem] leading-tight tracking-[-0.05em] transition-colors group-hover:text-[#f4d44d]">{t}</span>
                          <span className="mt-0.5 block text-sm text-white/45 group-hover:text-white/75">{b}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </TraceSpine>
          ))}
        </div>
      </div>
    </>
  );
}

/** Take 5: the picture fills the whole menu, with the pages in one quiet box on top of it. */
function Poster({ name, menu, onPick }: TakeProps) {
  return (
    <>
      <Image src={menu.img} alt="" fill unoptimized sizes="100vw" className={`object-cover opacity-60 ${art}`} />
      <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(9,9,9,0.92)_0%,rgba(9,9,9,0.35)_45%,rgba(9,9,9,0.1)_100%),linear-gradient(to_top,#090909_0%,rgba(9,9,9,0)_45%)]" />
      <div className={`${wrap} flex min-h-[400px] items-end justify-between gap-12 py-10`}>
        <div className="max-w-md pb-2">
          <p className={`text-[#f4d44d] ${mono}`}>Featured</p>
          <p className="mt-3 font-pixel text-[clamp(2.25rem,3.6vw,3.5rem)] leading-[0.92] tracking-[-0.06em]">{menu.feature.title}</p>
          <p className="mb-6 mt-3 text-[15px] leading-6 text-white/70">{menu.feature.body}</p>
          <FeatureLink menu={menu} onPick={onPick} />
        </div>
        <div className="w-[400px] shrink-0 self-start border border-white/15 bg-[#090909]/85 backdrop-blur-sm">
          <Head name={name} right={`${menu.links.length} steps`} />
          <TraceSpine className="mx-5 mb-4 mt-7">
            {(reach) => (
              <ul className="grid pt-2">
                {menu.links.map(([t, , href], i) => (
                  <li key={href} onMouseEnter={reach} onFocus={reach}>
                    <Link href={href} onClick={onPick} className="group flex items-center py-2">
                      <Tick />
                      <span className={`mr-3 text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                      <span className="flex-1 font-pixel text-2xl tracking-[-0.05em] transition-colors group-hover:text-[#f4d44d]">{t}</span>
                      <ArrowUpRight className="size-4 shrink-0 text-[#f4d44d] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </TraceSpine>
        </div>
      </div>
    </>
  );
}

export const MENU_TAKES = [OneLine, Spotlight, Drop, Open, Poster];
/** The take that hangs from its tab draws its own box, so the full-width panel behind it stays clear. */
export const FLOATING_TAKE = 3;
