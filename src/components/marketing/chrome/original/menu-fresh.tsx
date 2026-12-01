"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import type { TakeProps } from "./menu-takes";
import { PAINTERS, PixelArt } from "./pixel-art";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const ease = "duration-500 ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none";
const cover = "absolute inset-0 size-full object-cover";
// Each page gets its own moving picture, so the menu looks different on every tab.
const artFor = (index: number, i: number, shift = 0) => PAINTERS[(index * 5 + i * 3 + 9 + shift) % PAINTERS.length];

function Featured({ menu, onPick }: Pick<TakeProps, "menu" | "onPick">) {
  return (
    <Link href={menu.feature.href} onClick={onPick} className="group mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-8 py-4">
      <span className="flex min-w-0 items-baseline gap-4">
        <span className={`shrink-0 text-[#f4d44d] ${mono}`}>Featured</span>
        <span className="font-pixel text-xl tracking-[-0.05em]">{menu.feature.title}</span>
        <span className="truncate text-sm text-white/50">{menu.feature.body}</span>
      </span>
      <span className={`flex shrink-0 items-center gap-2 text-[#f4d44d] group-hover:text-white ${mono}`}>
        {menu.feature.label} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </span>
    </Link>
  );
}

function Corners() {
  return (
    <span className="pointer-events-none absolute inset-3" aria-hidden="true">
      {["left-0 top-0 border-l-2 border-t-2", "right-0 top-0 border-r-2 border-t-2", "bottom-0 left-0 border-b-2 border-l-2", "bottom-0 right-0 border-b-2 border-r-2"].map((c) => (
        <span key={c} className={`absolute size-4 border-[#f4d44d] ${c}`} />
      ))}
    </span>
  );
}

/**
 * Alive, turned up: one moving artwork runs behind the whole menu, and the tiles are windows onto it.
 * `steady` keeps every tile the same width, so nothing moves under the mouse.
 */
function AliveMenu({ index, menu, onPick, steady }: TakeProps & { steady: boolean }) {
  const [at, setAt] = useState(0);
  return (
    <>
      <div className="relative h-[420px] overflow-hidden border-b border-white/15">
        <PixelArt key={at} paint={artFor(index, at, steady ? 12 : 10)} w={720} h={210} label="" className={`${cover} animate-[chromeIn_.5s_cubic-bezier(.16,1,.3,1)_both]`} />
        <span className="pointer-events-none absolute inset-x-0 top-0 h-px animate-[chromeScan_3.2s_linear_infinite] bg-[#f4d44d]/60 motion-reduce:hidden" aria-hidden="true" />
        <ul className="relative flex h-full">
          {menu.links.map(([t, b, href], i) => (
            <li key={href} className={`min-w-0 border-r border-white/20 last:border-r-0 ${steady ? "" : `transition-[flex-grow] ${ease}`}`} style={{ flexGrow: !steady && at === i ? 5 : 1, flexBasis: 0 }}>
              <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`relative flex h-full flex-col justify-between overflow-hidden p-6 transition-colors duration-300 ${at === i ? "bg-[linear-gradient(to_top,rgba(9,9,9,0.9)_0%,rgba(9,9,9,0)_55%)]" : "bg-[#090909]/80 hover:bg-[#090909]/60"}`}>
                {at === i && <Corners />}
                <span className={`flex items-center gap-2 ${mono} ${at === i ? "text-[#f4d44d]" : "text-white/40"}`}>
                  0{i + 1}
                  {at === i && <span className="size-1.5 animate-[chromeBlink_1s_steps(1)_infinite] bg-[#f4d44d] motion-reduce:animate-none" aria-hidden="true" />}
                  {at === i && <span className="text-white/60">live</span>}
                </span>
                {steady ? (
                  <span>
                    <span className={`block font-pixel leading-none tracking-[-0.06em] ${at === i ? "text-[2.5rem]" : "text-[2rem] text-[#eceae3]/60"}`}>{t}</span>
                    <span className={`mt-3 flex items-start justify-between gap-3 text-[13px] leading-5 ${at === i ? "text-white/80" : "text-white/35"}`}>
                      {b}
                      <ArrowUpRight className={`size-5 shrink-0 text-[#f4d44d] transition-opacity ${at === i ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
                    </span>
                  </span>
                ) : at === i ? (
                  <span className="flex items-end justify-between gap-6">
                    <span>
                      <span className="block whitespace-nowrap font-pixel text-7xl leading-[0.85] tracking-[-0.07em]">{t}</span>
                      <span className="mt-4 block whitespace-nowrap text-[15px] text-white/75">{b}</span>
                    </span>
                    <span className="flex size-14 shrink-0 items-center justify-center bg-[#f4d44d] text-[#090909]">
                      <ArrowUpRight className="size-7" aria-hidden="true" />
                    </span>
                  </span>
                ) : (
                  <span className="whitespace-nowrap font-pixel text-2xl tracking-[-0.05em] text-[#eceae3]/70 [writing-mode:vertical-rl]">{t}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <Featured menu={menu} onPick={onPick} />
    </>
  );
}

const AlivePlus = (props: TakeProps) => <AliveMenu {...props} steady={false} />;
const AliveSteady = (props: TakeProps) => <AliveMenu {...props} steady />;

/** Board: six big boxes that never move. The one you point at flips to cream, and a moving picture for it plays on the right. */
function Board({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="grid grid-cols-[1fr_minmax(0,400px)] border-b border-white/15">
      <ul className="grid grid-cols-3 gap-px bg-white/15">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className="bg-[#090909]">
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group flex h-[170px] flex-col justify-between p-6 transition-colors duration-150 hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909]">
              <span className="flex items-center justify-between">
                <span className={`text-[#f4d44d] group-hover:text-[#090909] group-focus-visible:text-[#090909] ${mono}`}>0{i + 1}</span>
                <ArrowUpRight className="size-5 -translate-x-1 translate-y-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:translate-y-0 group-hover:opacity-100" aria-hidden="true" />
              </span>
              <span>
                <span className="block font-pixel text-[2.25rem] leading-none tracking-[-0.06em]">{t}</span>
                <span className="mt-2 block text-[13px] leading-5 text-white/55 group-hover:text-[#090909]/70 group-focus-visible:text-[#090909]/70">{b}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="relative overflow-hidden border-l border-white/15">
        <PixelArt key={at} paint={artFor(index, at, 9)} w={400} h={341} label="" className={`${cover} animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both]`} />
        <Link href={menu.feature.href} onClick={onPick} className={`group absolute inset-x-0 bottom-0 flex items-center justify-between bg-[#090909]/85 px-5 py-4 text-[#f4d44d] hover:text-white ${mono}`}>
          {menu.feature.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

/** Keys: a plain fast list. Every row lights up whole, and pressing 1 to 6 on the keyboard jumps straight to that page. */
function Keys({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  const router = useRouter();
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const link = menu.links[Number(e.key) - 1];
      if (!link || e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]"))) return;
      router.push(link[2]);
      onPick();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [menu, onPick, router]);
  return (
    <div className="grid grid-cols-[1fr_minmax(0,460px)] border-b border-white/15">
      <ul>
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className="border-b border-white/10 last:border-b-0">
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group flex h-[62px] items-center gap-6 pl-8 pr-6 transition-colors duration-100 hover:bg-[#f4d44d] hover:text-[#090909] focus-visible:bg-[#f4d44d] focus-visible:text-[#090909]">
              <kbd className="flex size-7 items-center justify-center border border-white/30 font-mono text-xs group-hover:border-[#090909] group-focus-visible:border-[#090909]">{i + 1}</kbd>
              <span className="w-64 font-pixel text-[2rem] leading-none tracking-[-0.06em]">{t}</span>
              <span className="flex-1 text-sm text-white/50 group-hover:text-[#090909]/75 group-focus-visible:text-[#090909]/75">{b}</span>
              <ArrowRight className="size-5 -translate-x-3 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="relative overflow-hidden border-l border-white/15">
        <PixelArt key={at} paint={artFor(index, at, 8)} w={460} h={377} label="" className={`${cover} animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both]`} />
        <p className={`absolute left-5 top-4 bg-[#090909]/80 px-2 py-1 text-white/60 ${mono}`}>
          <span className="text-[#f4d44d]">0{at + 1}</span> · {menu.links[at][0]}
        </p>
        <p className={`absolute bottom-4 left-5 bg-[#090909]/80 px-2 py-1 text-white/60 ${mono}`}>Tip: press 1 to 6 to jump</p>
      </div>
    </div>
  );
}

/** Everything: the whole site in one open menu. The section you opened is lit, the rest wait beside it, and every page is one move away. */
function Everything({ name, menu, menus, onPick }: TakeProps) {
  const all = Object.entries(menus ?? { [name]: menu });
  return (
    <div className="border-b border-white/15">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${all.length}, minmax(0, 1fr))` }}>
        {all.map(([title, m], s) => {
          const on = title === name;
          return (
            <div key={title} className={`relative border-r border-white/15 px-8 pb-7 pt-6 last:border-r-0 ${on ? "bg-white/[0.04]" : ""}`}>
              <span className={`absolute inset-x-0 top-0 h-0.5 origin-left bg-[#f4d44d] ${on ? "animate-[chromeRun_.5s_cubic-bezier(.16,1,.3,1)_both]" : "hidden"}`} aria-hidden="true" />
              <p className={`${mono} ${on ? "text-[#f4d44d]" : "text-white/40"}`}>
                0{s + 1} / {title}
              </p>
              <ul className="mt-4">
                {m.links.map(([t, b, href]) => (
                  <li key={href}>
                    <Link href={href} onClick={onPick} title={b} className={`group -mx-3 flex h-11 items-center justify-between px-3 font-pixel text-[1.6rem] leading-none tracking-[-0.05em] transition-colors duration-100 hover:bg-[#f4d44d] hover:text-[#090909] focus-visible:bg-[#f4d44d] focus-visible:text-[#090909] ${on ? "text-[#eceae3]" : "text-[#eceae3]/45"}`}>
                      {t}
                      <ArrowUpRight className="size-4 opacity-0 group-hover:opacity-100" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <div className="relative h-[72px] overflow-hidden border-t border-white/15">
        <PixelArt paint={PAINTERS[8]} w={720} h={36} label="" className={`${cover} opacity-70`} />
        <Link href={menu.feature.href} onClick={onPick} className="group absolute inset-0 mx-auto flex max-w-[1440px] items-center justify-between px-8">
          <span className="flex items-baseline gap-4 bg-[#090909]/85 px-3 py-2">
            <span className={`text-[#f4d44d] ${mono}`}>Featured</span>
            <span className="font-pixel text-xl tracking-[-0.05em]">{menu.feature.title}</span>
          </span>
          <span className={`flex items-center gap-2 bg-[#f4d44d] px-4 py-3 text-[#090909] ${mono}`}>
            {menu.feature.label} <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </span>
        </Link>
      </div>
    </div>
  );
}

/** Line: the six pages are stops along one line, like the steps of a run. The line lights up as far as the stop you point at. */
function Line({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="relative h-[360px] overflow-hidden border-b border-white/15">
      <PixelArt paint={artFor(index, 0)} w={720} h={180} label="" className={`${cover} opacity-35`} />
      <span className="absolute inset-0 bg-[linear-gradient(to_top,#090909_25%,rgba(9,9,9,0.3))]" aria-hidden="true" />
      <span className="absolute inset-x-0 top-[132px] h-px bg-[#eceae3]/30" aria-hidden="true" />
      <span className={`absolute left-0 top-[131px] h-[3px] bg-[#f4d44d] transition-[width] ${ease}`} style={{ width: `${((at + 0.5) / menu.links.length) * 100}%` }} aria-hidden="true" />
      <ul className="relative grid h-full grid-cols-6">
        {menu.links.map(([t, b, href], i) => (
          <li key={href}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`group flex h-full flex-col items-center px-4 pt-10 text-center transition-colors duration-150 ${at === i ? "bg-white/[0.05]" : ""}`}>
              <span className={`${mono} ${i <= at ? "text-[#f4d44d]" : "text-white/40"}`}>Stop 0{i + 1}</span>
              <span className={`mt-[58px] size-5 border-2 transition-all duration-200 ${i < at ? "border-[#f4d44d] bg-[#f4d44d]" : at === i ? "scale-150 border-[#f4d44d] bg-[#f4d44d] shadow-[0_0_18px_#f4d44d]" : "border-[#eceae3]/60 bg-[#090909]"}`} aria-hidden="true" />
              <span className={`mt-12 font-pixel text-[2rem] leading-none tracking-[-0.06em] ${at === i ? "" : "text-[#eceae3]/60"}`}>{t}</span>
              <span className={`mt-3 text-[13px] leading-5 ${at === i ? "text-white/80" : "text-white/40"}`}>{b}</span>
              <ArrowUpRight className={`mt-4 size-5 text-[#f4d44d] transition-opacity ${at === i ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Hub: a moving artwork sits in the middle and three pages hang off each side, each joined to it by a dotted line that lights when you point. */
function Hub({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  const side = (from: number, right: boolean) => (
    <ul className="grid content-center">
      {menu.links.slice(from, from + 3).map(([t, b, href], k) => {
        const i = from + k;
        return (
          <li key={href}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`flex h-[120px] items-center gap-5 px-8 transition-colors duration-150 ${right ? "flex-row-reverse text-right" : ""} ${at === i ? "bg-white/[0.05]" : ""}`}>
              <span className="shrink-0">
                <span className={`block ${mono} ${at === i ? "text-[#f4d44d]" : "text-white/40"}`}>0{i + 1}</span>
                <span className={`mt-2 block font-pixel text-[2.25rem] leading-none tracking-[-0.06em] ${at === i ? "text-[#f4d44d]" : ""}`}>{t}</span>
                <span className="mt-2 block text-[13px] text-white/55">{b}</span>
              </span>
              <span className={`h-px flex-1 transition-colors duration-200 ${at === i ? "bg-[#f4d44d]" : "bg-[repeating-linear-gradient(to_right,rgba(236,234,227,0.4)_0_2px,transparent_2px_7px)]"}`} aria-hidden="true" />
              <span className={`size-2.5 shrink-0 ${at === i ? "bg-[#f4d44d] shadow-[0_0_12px_#f4d44d]" : "bg-[#eceae3]/60"}`} aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <div className="grid grid-cols-[1fr_minmax(0,360px)_1fr] border-b border-white/15">
      {side(0, false)}
      <div className="relative h-[360px] overflow-hidden border-x border-white/15">
        <PixelArt key={at} paint={artFor(index, at, 1)} w={360} h={360} label="" className={`${cover} animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both]`} />
        <Link href={menu.feature.href} onClick={onPick} className={`group absolute inset-x-0 bottom-0 flex items-center justify-between bg-[#090909]/85 px-5 py-3 text-[#f4d44d] hover:text-white ${mono}`}>
          {menu.feature.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
      {side(3, true)}
    </div>
  );
}

export const MENU_FRESH = [AlivePlus, AliveSteady, Board, Keys, Everything, Line, Hub];
