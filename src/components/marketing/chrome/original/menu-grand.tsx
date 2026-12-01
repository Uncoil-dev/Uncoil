"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { ART } from "./menu-bold";
import type { Menu, TakeProps } from "./menu-takes";
import { PAINTERS, PixelArt } from "./pixel-art";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const art = "[image-rendering:pixelated]";
const ease = "duration-500 ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none";
const pic = (index: number, i: number) => `/images/landing/${ART[(index * 6 + i) % ART.length]}.png`;
const shade = "absolute inset-0 bg-[linear-gradient(to_top,#090909_8%,rgba(9,9,9,0)_60%)]";

function Pic({ index, i, on, sizes = "50vw" }: { index: number; i: number; on: boolean; sizes?: string }) {
  return <Image src={pic(index, i)} alt="" fill unoptimized sizes={sizes} className={`object-cover transition-all duration-500 ${on ? "opacity-90" : "opacity-30 grayscale"} ${art}`} />;
}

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

/** The open tile's words: big name, one line about it, and an arrow. */
function Words({ t, b, size = "text-5xl" }: { t: string; b: string; size?: string }) {
  return (
    <span className="relative flex items-end justify-between gap-6">
      <span>
        <span className={`block whitespace-nowrap font-pixel leading-none tracking-[-0.06em] ${size}`}>{t}</span>
        <span className="mt-3 block whitespace-nowrap text-[15px] text-white/70">{b}</span>
      </span>
      <ArrowUpRight className="size-8 shrink-0 text-[#f4d44d]" aria-hidden="true" />
    </span>
  );
}

const Side = ({ t }: { t: string }) => <span className="relative whitespace-nowrap font-pixel text-2xl tracking-[-0.05em] [writing-mode:vertical-rl]">{t}</span>;

/** Intro: the section introduces itself in big type on the left, and its pages open as a picture accordion on the right. */
function Intro({ name, index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="grid grid-cols-[minmax(0,340px)_1fr] border-b border-white/15">
      <div className="flex flex-col justify-between border-r border-white/15 p-8">
        <div>
          <p className={`text-[#f4d44d] ${mono}`}>0{index + 1} / Section</p>
          <p className="mt-4 font-pixel text-6xl leading-none tracking-[-0.06em]">{name}</p>
          <p className="mt-5 text-[15px] leading-6 text-white/60">{menu.feature.body}</p>
        </div>
        <Link href={menu.feature.href} onClick={onPick} className={`group inline-flex h-11 items-center justify-between gap-3 bg-[#f4d44d] px-4 text-black hover:bg-[#fff4b5] ${mono}`}>
          {menu.feature.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
      <ul className="flex h-[380px] gap-px bg-white/15">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className={`min-w-0 bg-[#090909] transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 6 : 1, flexBasis: 0 }}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="relative flex h-full flex-col justify-between overflow-hidden p-5">
              <Pic index={index} i={i} on={at === i} />
              <span className={shade} aria-hidden="true" />
              <span className={`relative text-[#f4d44d] ${mono}`}>0{i + 1}</span>
              {at === i ? <Words t={t} b={b} size="text-4xl" /> : <Side t={t} />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Bands: the accordion turned on its side. Six wide bands stacked top to bottom, and the one you point at opens into a panorama. */
function Bands({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <ul className="flex h-[440px] flex-col gap-px border-b border-white/15 bg-white/15">
      {menu.links.map(([t, b, href], i) => (
        <li key={href} className={`min-h-0 bg-[#090909] transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 7 : 1, flexBasis: 0 }}>
          <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="relative flex h-full items-center overflow-hidden">
            <Pic index={index} i={i} on={at === i} sizes="100vw" />
            <span className="absolute inset-0 bg-[linear-gradient(to_right,#090909_12%,rgba(9,9,9,0.1)_70%)]" aria-hidden="true" />
            <span className="relative mx-auto flex w-full max-w-[1440px] items-center gap-6 px-8">
              <span className={`w-8 text-[#f4d44d] ${mono}`}>0{i + 1}</span>
              <span className={`whitespace-nowrap font-pixel leading-none tracking-[-0.06em] transition-[font-size] duration-300 ${at === i ? "text-7xl" : "text-2xl text-[#eceae3]/70"}`}>{t}</span>
              {at === i && <span className="mt-6 text-[15px] text-white/70">{b}</span>}
              {at === i && <ArrowUpRight className="ml-auto size-10 text-[#f4d44d]" aria-hidden="true" />}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Slant: the same accordion cut on a diagonal, so the pictures lean into each other like blades. */
function Slant({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="overflow-hidden border-b border-white/15">
      <ul className="-mx-16 flex h-[400px]">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className={`min-w-0 -skew-x-[14deg] overflow-hidden border-r border-[#eceae3]/30 bg-[#090909] transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 5 : 1, flexBasis: 0 }}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="relative block h-full">
              <span className="absolute inset-y-0 -inset-x-24 skew-x-[14deg]">
                <Pic index={index} i={i} on={at === i} />
                <span className={shade} aria-hidden="true" />
              </span>
              <span className="absolute inset-0 flex skew-x-[14deg] flex-col justify-between py-6 pl-16 pr-10">
                <span className={`text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                {at === i ? <Words t={t} b={b} /> : <Side t={t} />}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const holes = "h-5 bg-[#090909] bg-[repeating-linear-gradient(to_right,transparent_0_10px,rgba(236,234,227,0.5)_10px_22px,transparent_22px_32px)] bg-[length:100%_8px] bg-center bg-no-repeat";

/** Film: the pages as frames on a strip of film, with sprocket holes and frame numbers. The frame you point at opens wide. */
function Film({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="border-b border-white/15 py-3">
      <div className={holes} aria-hidden="true" />
      <ul className="flex h-[340px] gap-2 bg-[#090909] px-2 py-2">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className={`min-w-0 transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 5 : 1, flexBasis: 0 }}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`relative flex h-full flex-col justify-between overflow-hidden border p-4 transition-colors ${at === i ? "border-[#f4d44d]" : "border-white/20"}`}>
              <Pic index={index} i={i} on={at === i} />
              <span className={shade} aria-hidden="true" />
              <span className={`relative flex justify-between ${mono}`}>
                <span className="text-[#f4d44d]">{i + 1}A</span>
                {at === i && <span className="text-white/60">Uncoil · frame {String((index * 6 + i + 1) * 4).padStart(3, "0")}</span>}
              </span>
              {at === i ? <Words t={t} b={b} /> : <Side t={t} />}
            </Link>
          </li>
        ))}
      </ul>
      <div className={holes} aria-hidden="true" />
    </div>
  );
}

/** Contents: a table of contents in huge type on the left, and one big picture on the right that changes with the line you point at. */
function Contents({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="grid h-[420px] grid-cols-[minmax(0,1fr)_1.25fr] border-b border-white/15">
      <ul className="flex flex-col justify-center border-r border-white/15 py-4">
        {menu.links.map(([t, , href], i) => (
          <li key={href}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`group flex items-baseline gap-5 px-8 py-1.5 transition-colors ${at === i ? "text-[#eceae3]" : "text-[#eceae3]/30"}`}>
              <span className={`${mono} ${at === i ? "text-[#f4d44d]" : ""}`}>0{i + 1}</span>
              <span className={`font-pixel text-[2.75rem] leading-none tracking-[-0.06em] transition-transform duration-300 ${at === i ? "translate-x-3" : ""}`}>{t}</span>
              <span className={`h-px flex-1 self-center bg-[#f4d44d] transition-transform duration-300 origin-left ${at === i ? "scale-x-100" : "scale-x-0"}`} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <div className="relative overflow-hidden">
        {menu.links.map(([, , href], i) => (
          <Image key={href} src={pic(index, i)} alt="" fill unoptimized sizes="55vw" className={`object-cover transition-all duration-700 ${at === i ? "scale-100 opacity-90" : "scale-110 opacity-0"} ${art}`} />
        ))}
        <div key={at} className="absolute bottom-6 left-6 w-72 animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both] bg-[#eceae3] p-4 text-[#090909]">
          <p className="flex items-center justify-between font-pixel text-2xl leading-none tracking-[-0.05em]">
            {menu.links[at][0]} <ArrowUpRight className="size-5" aria-hidden="true" />
          </p>
          <p className="mt-2 text-[13px] leading-5 text-[#090909]/70">{menu.links[at][1]}</p>
        </div>
      </div>
    </div>
  );
}

/** Deck: the pictures are a fanned hand of cards. The one you point at straightens up and slides out of the hand. */
function Deck({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(2);
  return (
    <div className="overflow-hidden border-b border-white/15">
      <ul className="relative mx-auto h-[430px] max-w-[1280px]">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className={`absolute top-14 w-[21%] transition-all ${ease}`} style={{ left: `${2.5 + i * 14.8}%`, zIndex: at === i ? 20 : 10 - Math.abs(at - i), transform: at === i ? "translateY(-28px) rotate(0deg)" : `translateY(${Math.abs(i - 2.5) * 10}px) rotate(${(i - 2.5) * 4}deg)` }}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`relative flex h-[330px] flex-col justify-between overflow-hidden border bg-[#090909] p-5 transition-shadow ${at === i ? "border-[#f4d44d] shadow-[10px_10px_0_#f4d44d]" : "border-[#eceae3]/40"}`}>
              <Pic index={index} i={i} on={at === i} sizes="26vw" />
              <span className={shade} aria-hidden="true" />
              <span className={`relative text-[#f4d44d] ${mono}`}>0{i + 1}</span>
              <span className={`relative ${i > at ? "text-right" : ""}`}>
                <span className="block font-pixel text-[2rem] leading-none tracking-[-0.06em]">{t}</span>
                {at === i && <span className="mt-2 block text-[13px] leading-5 text-white/70">{b}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Wall: one big screen on the left shows the page you point at, and the six pages sit beside it as a wall of small pictures. */
function Wall({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="grid h-[420px] grid-cols-2 gap-px border-b border-white/15 bg-white/15">
      <Link href={menu.links[at][2]} onClick={onPick} className="relative flex flex-col justify-between overflow-hidden bg-[#090909] p-8">
        {menu.links.map(([, , href], i) => (
          <Image key={href} src={pic(index, i)} alt="" fill unoptimized sizes="50vw" className={`object-cover transition-opacity duration-500 ${at === i ? "opacity-90" : "opacity-0"} ${art}`} />
        ))}
        <span className={shade} aria-hidden="true" />
        <span className={`relative text-[#f4d44d] ${mono}`}>Now showing · 0{at + 1} / 06</span>
        <span key={at} className="animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both]">
          <Words t={menu.links[at][0]} b={menu.links[at][1]} size="text-7xl" />
        </span>
      </Link>
      <ul className="grid grid-cols-3 grid-rows-2 gap-px">
        {menu.links.map(([t, , href], i) => (
          <li key={href} className="bg-[#090909]">
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="relative flex h-full flex-col justify-between overflow-hidden p-4">
              <Pic index={index} i={i} on={at === i} sizes="17vw" />
              <span className={shade} aria-hidden="true" />
              <span className={`relative flex items-center gap-2 text-[#f4d44d] ${mono}`}>
                0{i + 1} {at === i && <span className="size-1.5 animate-[chromeBlink_1s_steps(1)_infinite] bg-[#f4d44d] motion-reduce:animate-none" aria-hidden="true" />}
              </span>
              <span className="relative font-pixel text-2xl leading-none tracking-[-0.05em]">{t}</span>
              <span className={`absolute inset-x-0 bottom-0 h-1 origin-left bg-[#f4d44d] transition-transform duration-300 ${at === i ? "scale-x-100" : "scale-x-0"}`} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Curtain: the open picture takes almost the whole screen, the rest shrink to slivers, and the page name is set as big as a poster. */
function Curtain({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <ul className="flex h-[460px] gap-px border-b border-white/15 bg-white/15">
      {menu.links.map(([t, b, href], i) => (
        <li key={href} className={`min-w-[64px] bg-[#090909] transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 1 : 0, flexBasis: 64 }}>
          <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} aria-label={t} className="relative flex h-full flex-col justify-between overflow-hidden p-5">
            <Pic index={index} i={i} on={at === i} sizes="80vw" />
            <span className={shade} aria-hidden="true" />
            <span className={`relative text-[#f4d44d] ${mono}`}>0{i + 1}</span>
            {at === i ? (
              <span className="relative flex items-end justify-between gap-8">
                <span className="whitespace-nowrap font-pixel text-[clamp(5rem,10vw,9.5rem)] leading-[0.8] tracking-[-0.07em]">{t}</span>
                <span className="mb-1 w-64 shrink-0 bg-[#eceae3] p-4 text-[#090909]">
                  <span className="block text-[13px] leading-5">{b}</span>
                  <span className={`mt-3 flex items-center justify-between border-t border-[#090909]/25 pt-3 ${mono}`}>
                    Open <ArrowRight className="size-4" aria-hidden="true" />
                  </span>
                </span>
              </span>
            ) : (
              <span className={`relative text-white/50 [writing-mode:vertical-rl] ${mono}`}>{t}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Alive: the same accordion, but the open tile is not a still picture. It is a moving piece of pixel art that follows your mouse. */
function Alive({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <>
      <ul className="flex h-[400px] gap-px border-b border-white/15 bg-white/15">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className={`min-w-0 bg-[#090909] transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 5 : 1, flexBasis: 0 }}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="relative flex h-full flex-col justify-between overflow-hidden p-5">
              {at === i ? <PixelArt paint={PAINTERS[(index * 2 + i + 3) % PAINTERS.length]} w={520} h={300} label="" className="absolute inset-0 size-full object-cover" /> : <Pic index={index} i={i} on={false} />}
              <span className={`pointer-events-none ${shade}`} aria-hidden="true" />
              <span className={`pointer-events-none relative flex items-center gap-2 text-[#f4d44d] ${mono}`}>
                0{i + 1} {at === i && <span className="text-white/50">· live</span>}
              </span>
              <span className="pointer-events-none">{at === i ? <Words t={t} b={b} /> : <Side t={t} />}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Featured menu={menu} onPick={onPick} />
    </>
  );
}

/** Stairs: the tiles step down across the screen like a staircase. The one you point at widens and lights its edge. */
function Stairs({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="border-b border-white/15">
      <ul className="mx-auto flex h-[460px] max-w-[1440px] gap-3 px-8 pt-5">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className={`h-[310px] min-w-0 transition-[flex-grow] ${ease}`} style={{ flexGrow: at === i ? 4 : 1, flexBasis: 0, marginTop: i * 22 }}>
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`relative flex h-full flex-col justify-between overflow-hidden border p-5 transition-all duration-300 ${at === i ? "border-[#f4d44d] shadow-[8px_8px_0_#f4d44d]" : "border-white/20"}`}>
              <Pic index={index} i={i} on={at === i} />
              <span className={shade} aria-hidden="true" />
              <span className={`relative text-[#f4d44d] ${mono}`}>Step 0{i + 1}</span>
              {at === i ? <Words t={t} b={b} size="text-4xl" /> : <Side t={t} />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const MENU_GRAND = [Intro, Bands, Slant, Film, Contents, Deck, Wall, Curtain, Alive, Stairs];

type PhoneProps = { menus: Record<string, Menu>; onPick: () => void };

/** Phone menu, cards: each section is a tall picture card. Tap one and its pages slide in as a row of pictures you swipe through. */
export function PhoneCards({ menus, onPick }: PhoneProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="-mx-5 grid gap-3 bg-[#090909] px-3 py-3">
      {Object.entries(menus).map(([name, menu], s) => (
        <div key={name} className={`min-w-0 border ${at === s ? "border-[#f4d44d]" : "border-white/15"}`}>
          <button type="button" onClick={() => setAt(s)} aria-expanded={at === s} className={`relative flex w-full items-end justify-between overflow-hidden p-4 text-left transition-[height] duration-300 ${at === s ? "h-[120px]" : "h-[76px]"}`}>
            <Pic index={s} i={at === s ? 2 : 1} on={at === s} sizes="100vw" />
            <span className={shade} aria-hidden="true" />
            <span className="relative font-pixel text-[2.5rem] leading-none tracking-[-0.06em]">{name}</span>
            <span className={`relative text-[#f4d44d] ${mono}`}>0{s + 1} / 0{Object.keys(menus).length}</span>
          </button>
          {at === s && (
            <ul className="flex snap-x gap-2 overflow-x-auto p-2 [scrollbar-width:none]">
              {menu.links.map(([t, b, href], i) => (
                <li key={href} className="w-[46%] shrink-0 snap-start animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both]" style={{ animationDelay: `${i * 40}ms` }}>
                  <Link href={href} onClick={onPick} className="relative flex h-[190px] flex-col justify-between overflow-hidden border border-white/15 p-3">
                    <Pic index={s} i={i} on sizes="50vw" />
                    <span className={shade} aria-hidden="true" />
                    <span className={`relative text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                    <span className="relative">
                      <span className="block font-pixel text-xl leading-none tracking-[-0.05em]">{t}</span>
                      <span className="mt-1.5 block text-[12px] leading-4 text-white/65">{b}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

/** Phone menu, screen: one live picture at the top, the sections as a row of tabs under it, and the pages as a big plain list. */
export function PhoneScreen({ menus, onPick }: PhoneProps) {
  const [at, setAt] = useState(0);
  const names = Object.keys(menus);
  const menu = menus[names[at]];
  return (
    <div className="-mx-5 bg-[#090909]">
      <div className="relative h-[170px] overflow-hidden border-y border-white/15">
        <PixelArt key={at} paint={PAINTERS[(at * 2 + 3) % PAINTERS.length]} w={390} h={170} label="" className="absolute inset-0 size-full object-cover" />
        <span className={`pointer-events-none ${shade}`} aria-hidden="true" />
        <p key={names[at]} className="pointer-events-none absolute bottom-3 left-5 animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both] font-pixel text-[3.25rem] leading-none tracking-[-0.06em]">{names[at]}</p>
      </div>
      <div className="grid border-b border-white/15" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
        {names.map((n, s) => (
          <button key={n} type="button" onClick={() => setAt(s)} aria-pressed={at === s} className={`relative h-12 border-r border-white/15 last:border-r-0 ${mono} ${at === s ? "bg-[#f4d44d] text-[#090909]" : "text-white/60"}`}>
            {n}
          </button>
        ))}
      </div>
      <ul key={at} className="px-5 py-2">
        {menu.links.map(([t, b, href], i) => (
          <li key={href} className="animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both] border-b border-white/10 last:border-b-0" style={{ animationDelay: `${i * 40}ms` }}>
            <Link href={href} onClick={onPick} className="flex items-center gap-4 py-3">
              <span className={`text-[#f4d44d] ${mono}`}>0{i + 1}</span>
              <span className="flex-1">
                <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{t}</span>
                <span className="mt-1.5 block text-[13px] text-white/50">{b}</span>
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-[#f4d44d]" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
