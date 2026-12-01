"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, Minus, Plus } from "lucide-react";
import { ART } from "./menu-bold";
import type { Menu, TakeProps } from "./menu-takes";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const art = "[image-rendering:pixelated]";
const pic = (index: number, i: number) => `/images/landing/${ART[(index * 6 + i) % ART.length]}.png`;
const shade = "absolute inset-0 bg-[linear-gradient(to_top,#090909_8%,rgba(9,9,9,0)_60%)]";

/** Accordion: one picture is always open wide; the rest wait as narrow strips with their names turned on end. */
function Accordion({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <>
    <ul className="flex h-[360px] gap-px border-b border-white/15 bg-white/15">
      {menu.links.map(([t, b, href], i) => (
        <li key={href} className="min-w-0 bg-[#090909] transition-[flex-grow] duration-500 ease-[cubic-bezier(.16,1,.3,1)] motion-reduce:transition-none" style={{ flexGrow: at === i ? 5 : 1, flexBasis: 0 }}>
          <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="relative flex h-full flex-col justify-between overflow-hidden p-5">
            <Image src={pic(index, i)} alt="" fill unoptimized sizes="50vw" className={`object-cover transition-all duration-500 ${at === i ? "opacity-90" : "opacity-30 grayscale"} ${art}`} />
            <span className={shade} aria-hidden="true" />
            <span className={`relative text-[#f4d44d] ${mono}`}>0{i + 1}</span>
            {at === i ? (
              <span className="relative flex items-end justify-between gap-6">
                <span>
                  <span className="block whitespace-nowrap font-pixel text-5xl leading-none tracking-[-0.06em]">{t}</span>
                  <span className="mt-3 block whitespace-nowrap text-[15px] text-white/70">{b}</span>
                </span>
                <ArrowUpRight className="size-8 shrink-0 text-[#f4d44d]" aria-hidden="true" />
              </span>
            ) : (
              <span className="relative whitespace-nowrap font-pixel text-2xl tracking-[-0.05em] [writing-mode:vertical-rl]">{t}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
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
    </>
  );
}

/** Backdrop: one big picture fills the menu and changes with the page you point at; the pages are a row of tabs along the bottom. */
function Backdrop({ index, menu, onPick }: TakeProps) {
  const [at, setAt] = useState(0);
  return (
    <div className="relative h-[400px] overflow-hidden">
      {menu.links.map(([, , href], i) => (
        <Image key={href} src={pic(index, i)} alt="" fill unoptimized sizes="100vw" className={`object-cover transition-opacity duration-500 ${at === i ? "opacity-75" : "opacity-0"} ${art}`} />
      ))}
      <span className="absolute inset-0 bg-[linear-gradient(to_right,rgba(9,9,9,0.92)_0%,rgba(9,9,9,0.3)_55%,rgba(9,9,9,0)_100%)]" aria-hidden="true" />
      <div key={at} className="absolute left-8 top-12 animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both]">
        <p className={`text-[#f4d44d] ${mono}`}>0{at + 1} / 0{menu.links.length}</p>
        <p className="mt-4 font-pixel text-[clamp(3rem,6vw,5.5rem)] leading-none tracking-[-0.06em]">{menu.links[at][0]}</p>
        <p className="mt-4 text-lg text-white/70">{menu.links[at][1]}</p>
      </div>
      <ul className="absolute inset-x-0 bottom-0 grid grid-cols-6 border-t border-white/20 bg-[#090909]/80 backdrop-blur-sm">
        {menu.links.map(([t, , href], i) => (
          <li key={href} className="border-r border-white/15 last:border-r-0">
            <Link href={href} onClick={onPick} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className={`relative flex h-16 items-center gap-3 px-5 transition-colors ${at === i ? "text-[#eceae3]" : "text-[#eceae3]/45"}`}>
              <span className={`absolute inset-x-0 -top-px h-0.5 origin-left bg-[#f4d44d] transition-transform duration-300 ${at === i ? "scale-x-100" : "scale-x-0"}`} aria-hidden="true" />
              <span className={`text-[#f4d44d] ${mono}`}>0{i + 1}</span>
              <span className="font-pixel text-xl tracking-[-0.05em]">{t}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Skyline: the pictures stand apart at different heights, like a row of buildings. The one you point at steps forward. */
function Skyline({ index, menu, onPick }: TakeProps) {
  return (
    <ul className="mx-auto grid h-[400px] max-w-[1440px] grid-cols-6 items-end gap-4 px-8 pb-8 pt-6">
      {menu.links.map(([t, b, href], i) => (
        <li key={href} style={{ height: `${[78, 100, 64, 90, 70, 84][i]}%` }}>
          <Link href={href} onClick={onPick} className="group relative flex h-full flex-col justify-end overflow-hidden border border-white/15 p-4 transition-all duration-300 hover:-translate-y-3 hover:border-[#f4d44d] focus-visible:-translate-y-3 focus-visible:border-[#f4d44d]">
            <Image src={pic(index, i)} alt="" fill unoptimized sizes="17vw" className={`object-cover opacity-40 grayscale transition-all duration-500 group-hover:opacity-95 group-hover:grayscale-0 ${art}`} />
            <span className={shade} aria-hidden="true" />
            <span className={`absolute left-4 top-4 text-[#f4d44d] ${mono}`}>0{i + 1}</span>
            <span className="relative font-pixel text-2xl leading-none tracking-[-0.05em]">{t}</span>
            <span className="relative mt-2 text-[13px] leading-5 text-white/60">{b}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Cards: each page is its own card, picture on top and words underneath. The card you point at lifts off the page. */
function Cards({ index, menu, onPick }: TakeProps) {
  return (
    <ul className="mx-auto grid max-w-[1440px] grid-cols-6 gap-5 px-8 py-8">
      {menu.links.map(([t, b, href], i) => (
        <li key={href}>
          <Link href={href} onClick={onPick} className="group block h-full border border-white/15 bg-[#090909] transition-all duration-200 hover:-translate-x-1 hover:-translate-y-1 hover:border-[#f4d44d] hover:shadow-[7px_7px_0_#f4d44d] focus-visible:border-[#f4d44d] focus-visible:shadow-[7px_7px_0_#f4d44d]">
            <span className="relative block aspect-[4/3] overflow-hidden border-b border-white/15">
              <Image src={pic(index, i)} alt="" fill unoptimized sizes="17vw" className={`object-cover opacity-55 grayscale transition-all duration-500 group-hover:opacity-100 group-hover:grayscale-0 ${art}`} />
            </span>
            <span className="block p-4">
              <span className="flex items-center justify-between">
                <span className={`text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                <ArrowUpRight className="size-4 text-[#f4d44d] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
              </span>
              <span className="mt-3 block font-pixel text-2xl leading-none tracking-[-0.05em]">{t}</span>
              <span className="mt-2 block text-[13px] leading-5 text-white/55">{b}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Labels: bright pictures with a cream label under each one, like prints in a shop. The label you point at turns yellow. */
function Labels({ index, menu, onPick }: TakeProps) {
  return (
    <ul className="grid grid-cols-6 gap-px bg-[#090909]">
      {menu.links.map(([t, b, href], i) => (
        <li key={href}>
          <Link href={href} onClick={onPick} className="group block">
            <span className="relative block h-[230px] overflow-hidden bg-[#090909]">
              <Image src={pic(index, i)} alt="" fill unoptimized sizes="17vw" className={`object-cover opacity-75 transition-transform duration-700 group-hover:scale-110 group-hover:opacity-100 ${art}`} />
            </span>
            <span className="block h-[118px] bg-[#eceae3] p-4 text-[#090909] transition-colors duration-200 group-hover:bg-[#f4d44d] group-focus-visible:bg-[#f4d44d]">
              <span className="flex items-baseline justify-between">
                <span className="font-pixel text-2xl leading-none tracking-[-0.05em]">{t}</span>
                <span className={mono}>0{i + 1}</span>
              </span>
              <span className="mt-2 block text-[13px] leading-5 text-[#090909]/65">{b}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export const MENU_GALLERY = [Accordion, Backdrop, Skyline, Cards, Labels];

/**
 * The phone menu that goes with the picture menu: each section is a picture strip, and the open
 * one unfolds into its pages. One section is always open.
 */
export function PhoneSections({ menus, onPick }: { menus: Record<string, Menu>; onPick: () => void }) {
  const [at, setAt] = useState(0);
  return (
    <div className="-mx-5 border-y border-white/15 bg-[#090909]">
      {Object.entries(menus).map(([name, menu], s) => (
        <div key={name} className="border-b border-white/15 last:border-b-0">
          <button type="button" onClick={() => setAt(s)} aria-expanded={at === s} className="relative flex h-[88px] w-full items-center justify-between overflow-hidden px-5 text-left">
            <Image src={pic(s, 1)} alt="" fill unoptimized sizes="100vw" className={`object-cover transition-all duration-500 ${at === s ? "opacity-80" : "opacity-25 grayscale"} ${art}`} />
            <span className="absolute inset-0 bg-[linear-gradient(to_right,#090909_10%,rgba(9,9,9,0.2)_100%)]" aria-hidden="true" />
            <span className="relative flex items-baseline gap-3">
              <span className={`text-[#f4d44d] ${mono}`}>0{s + 1}</span>
              <span className="font-pixel text-[2.5rem] leading-none tracking-[-0.06em]">{name}</span>
            </span>
            {at === s ? <Minus className="relative size-5 text-[#f4d44d]" aria-hidden="true" /> : <Plus className="relative size-5 text-white/60" aria-hidden="true" />}
          </button>
          {at === s && (
            <ul className="px-5 pb-4 pt-1">
              {menu.links.map(([t, b, href], i) => (
                <li key={href} className="animate-[chromeIn_.4s_cubic-bezier(.16,1,.3,1)_both] border-t border-white/10 first:border-t-0" style={{ animationDelay: `${i * 40}ms` }}>
                  <Link href={href} onClick={onPick} className="flex items-center justify-between gap-4 py-3">
                    <span>
                      <span className="block font-pixel text-2xl leading-none tracking-[-0.05em]">{t}</span>
                      <span className="mt-1.5 block text-[13px] text-white/50">{b}</span>
                    </span>
                    <ArrowUpRight className="size-4 shrink-0 text-[#f4d44d]" aria-hidden="true" />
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
