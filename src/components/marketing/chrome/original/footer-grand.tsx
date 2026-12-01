"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { FOOTER_GROUPS } from "../links";
import { Legal } from "./footer-takes";
import { PixelArt, paintBars, paintCity, paintFlow, paintGlobe, paintGraph, paintRidges, paintTunnel, paintVortex, paintWaves } from "./pixel-art";
import { PixelWordmark } from "./pixel-wordmark";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const box = "mx-auto max-w-[1440px] px-5 md:px-8";
const shell = "overflow-hidden bg-[#090909] text-[#eceae3]";
const ALL = FOOTER_GROUPS.flatMap(([, links]) => links.map((l) => l));

function Group({ i, align = "left" }: { i: number; align?: "left" | "right" }) {
  const [title, links] = FOOTER_GROUPS[i];
  return (
    <div className={align === "right" ? "lg:text-right" : ""}>
      <p className={`text-white/50 ${mono}`}>
        <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
      </p>
      <ul className="mt-3 grid gap-0.5">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-sm leading-7 text-white/65 transition-colors hover:text-[#f4d44d] lg:leading-6">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Cols({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Footer" className={`grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-5 ${className}`}>
      {FOOTER_GROUPS.map(([title], i) => (
        <Group key={title} i={i} />
      ))}
    </nav>
  );
}

function Buttons({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-wrap gap-3 ${className}`}>
      <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
        Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <Link href="/docs" className={`inline-flex h-12 items-center border border-white/25 px-6 hover:bg-white hover:text-black ${mono}`}>
        Read the docs
      </Link>
    </div>
  );
}

const HEAD = "font-pixel leading-[0.92] tracking-[-0.06em]";

function News({ className = "" }: { className?: string }) {
  return (
    <div className={`grid content-start gap-4 ${className}`}>
      <p className={`text-white/50 ${mono}`}>The dispatch · one email a month</p>
      <p className="max-w-md text-lg leading-7 text-white/85">Notes on debugging agents, plus what shipped.</p>
      <NewsletterCapture />
    </div>
  );
}

/** Peaks: a mountain range of drifting lines runs edge to edge, the headline sits on its slope, and the logo closes the page. */
export function FooterPeaks() {
  return (
    <footer className={shell}>
      <div className="relative">
        <PixelArt paint={paintRidges} w={720} h={230} label="Ridges of drifting lines with one lit ridge" className="block w-full" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,#090909,transparent)]" aria-hidden="true" />
      </div>
      <div className={`${box} relative -mt-6 md:-mt-16`}>
        <div className="flex flex-col items-center gap-7 text-center">
          <p className={`${HEAD} text-[clamp(2.5rem,6vw,5.5rem)]`}>See every step<br />your agent takes.</p>
          <Buttons className="justify-center" />
        </div>
        <Cols className="mt-16 border-t border-white/15 pt-10" />
        <div className="mt-14 grid items-center gap-10 border-t border-white/15 pt-10 lg:grid-cols-[1fr_1.6fr]">
          <News />
          <PixelWordmark />
        </div>
        <div className="mt-10">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Shore: the big logo stands in a rolling sea of dots at the bottom of the page. Links and newsletter sit calm above it. */
export function FooterShore() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-16`}>
        <div className="grid gap-12 lg:grid-cols-[1.1fr_1fr]">
          <div className="grid gap-7">
            <p className={`${HEAD} text-[clamp(2.5rem,4.6vw,4.5rem)]`}>See every step<br />your agent takes.</p>
            <Buttons />
          </div>
          <News className="lg:justify-self-end" />
        </div>
        <Cols className="mt-16 border-t border-white/15 pt-10" />
      </div>
      <div className="relative mt-10">
        <PixelArt paint={paintWaves} w={720} h={300} label="A sea of dots rolling toward you" className="block w-full" />
        <div className={`${box} absolute inset-x-0 top-[8%]`}>
          <PixelWordmark />
        </div>
      </div>
      <div className={`${box} relative -mt-10 bg-[linear-gradient(to_top,#090909_70%,transparent)] pt-10`}>
        <Legal />
      </div>
    </footer>
  );
}

/** Switchboard: five big words on the left pick what the right side lists, with a tunnel of frames flying between them. */
export function FooterSwitch() {
  const [at, setAt] = useState(0);
  return (
    <footer className={shell}>
      <div className={`${box} pt-14`}>
        <nav aria-label="Footer" className="hidden items-center gap-8 lg:grid lg:grid-cols-[1fr_minmax(0,440px)_1fr]">
          <ul>
            {FOOTER_GROUPS.map(([title], i) => (
              <li key={title}>
                <button type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)} aria-pressed={at === i} className={`group flex items-baseline gap-4 font-pixel text-[clamp(2.75rem,4.6vw,4.5rem)] leading-[1.05] tracking-[-0.06em] transition-colors ${at === i ? "text-[#eceae3]" : "text-[#eceae3]/25"}`}>
                  <span className={`${mono} ${at === i ? "text-[#f4d44d]" : "text-white/30"}`}>0{i + 1}</span>
                  {title}
                </button>
              </li>
            ))}
          </ul>
          <PixelArt paint={paintTunnel} w={300} h={300} label="A tunnel of dotted frames with a lit doorway" />
          <ul className="grid justify-items-end gap-1">
            {FOOTER_GROUPS[at][1].map(([label, href]) => (
              <li key={href}>
                <Link href={href} className="group flex items-center gap-3 font-pixel text-[1.75rem] leading-[1.5] tracking-[-0.05em] text-[#eceae3]/80 hover:text-[#f4d44d]">
                  {label} <ArrowUpRight className="size-5 text-[#f4d44d] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="lg:hidden">
          <PixelArt paint={paintTunnel} w={300} h={220} label="A tunnel of dotted frames with a lit doorway" />
          <Cols className="mt-8" />
        </div>
        <div className="mt-14 grid gap-px border border-white/15 bg-white/15 lg:grid-cols-2">
          <News className="bg-[#090909] p-6 md:p-8" />
          <div className="grid content-between gap-6 bg-[#090909] p-6 md:p-8">
            <p className={`${HEAD} text-[clamp(2rem,3vw,3rem)]`}>See every step your agent takes.</p>
            <Buttons />
          </div>
        </div>
        <PixelWordmark className="mb-8 mt-12" />
        <Legal />
      </div>
    </footer>
  );
}

/** Planet: a huge turning globe rises off the left edge, and everything else is set in a tidy block to its right. */
export function FooterPlanet() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-10`}>
        <div className="grid items-center gap-10 lg:grid-cols-[0.85fr_1.15fr]">
          <div className="mx-auto w-[min(100%,26rem)] lg:-ml-[32%] lg:w-[132%] lg:max-w-none">
            <PixelArt paint={paintGlobe} w={400} h={400} label="A turning globe of dots with one lit orbit" />
          </div>
          <div>
            <p className={`${HEAD} text-[clamp(2.5rem,4.8vw,4.75rem)]`}>See every step<br />your agent takes.</p>
            <Buttons className="mt-7" />
            <nav aria-label="Footer" className="mt-12 grid grid-cols-2 gap-x-6 gap-y-10 border-t border-white/15 pt-8 md:grid-cols-3">
              {FOOTER_GROUPS.map(([title], i) => (
                <Group key={title} i={i} />
              ))}
              <div className="col-span-2 md:col-span-1">
                <News />
              </div>
            </nav>
          </div>
        </div>
        <PixelWordmark className="mb-8 mt-14" />
        <Legal />
      </div>
    </footer>
  );
}

function Index({ from, to, align = "left" }: { from: number; to: number; align?: "left" | "right" }) {
  return (
    <ul className={`grid gap-px font-mono text-[13px] ${align === "right" ? "lg:text-right" : ""}`}>
      {ALL.slice(from, to).map(([label, href], i) => (
        <li key={href}>
          <Link href={href} className={`group flex items-baseline gap-3 py-1 text-white/60 hover:text-[#f4d44d] ${align === "right" ? "lg:flex-row-reverse" : ""}`}>
            <span className="text-white/30 group-hover:text-[#f4d44d]">{String(from + i + 1).padStart(2, "0")}</span>
            <span>{label}</span>
            <span className="flex-1 border-b border-dotted border-white/15" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Exhibit: the art hangs in a frame like a piece in a gallery, with a cream wall label, and the whole site is a numbered index around it. */
export function FooterExhibit() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-16`}>
        <nav aria-label="Footer" className="grid items-center gap-10 lg:grid-cols-[1fr_minmax(0,520px)_1fr]">
          <div className="order-2 lg:order-1">
            <Index from={0} to={15} />
          </div>
          <div className="order-1 lg:order-2">
            <div className="border border-[#eceae3]/50 p-3 shadow-[10px_10px_0_rgba(236,234,227,0.12)]">
              <div className="border border-white/15">
                <PixelArt paint={paintVortex} w={360} h={300} label="A whirlpool of dots around a lit core" />
              </div>
            </div>
            <div className="ml-auto mt-5 w-[min(100%,17rem)] bg-[#eceae3] p-4 text-[#090909]">
              <p className="font-pixel text-xl leading-none tracking-[-0.05em]">One run, every step</p>
              <p className={`mt-2 text-[#090909]/60 ${mono}`}>Live pixels on black · Uncoil, 2026</p>
            </div>
          </div>
          <div className="order-3">
            <Index from={15} to={30} align="right" />
          </div>
        </nav>
        <div className="mt-14 grid gap-10 border-t border-white/15 pt-10 lg:grid-cols-2">
          <News />
          <div className="grid content-between gap-6 lg:justify-items-end lg:text-right">
            <p className={`${HEAD} text-[clamp(2rem,3.4vw,3.25rem)]`}>See every step<br />your agent takes.</p>
            <Buttons />
          </div>
        </div>
        <PixelWordmark className="mb-8 mt-12" />
        <Legal />
      </div>
    </footer>
  );
}

const cell = "bg-[#090909] p-6 md:p-7";

/** Tiles: the footer as a wall of boxes. One holds the living city, one is the yellow start button, and the rest hold the links, the newsletter and the logo. */
export function FooterTiles() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-14`}>
        <div className="grid grid-cols-2 gap-px border border-white/15 bg-white/15 lg:grid-cols-6">
          <div className="relative col-span-2 bg-[#090909] lg:col-span-3 lg:row-span-2">
            <PixelArt paint={paintCity} w={420} h={330} label="A pixel city whose towers rise and sink" />
            <p className={`absolute left-6 top-6 text-white/50 ${mono}`}>
              <span className="mr-2 inline-block size-1.5 bg-[#f4d44d]" aria-hidden="true" />
              Live · move your mouse over it
            </p>
          </div>
          <Link href={appHref("/sign-up")} className="group col-span-2 flex min-h-[200px] flex-col justify-between bg-[#f4d44d] p-6 text-[#090909] transition-colors hover:bg-[#fff4b5] md:p-7 lg:col-span-3">
            <span className={mono}>First trace in five minutes</span>
            <span className={`flex items-end justify-between ${HEAD} text-[clamp(2.5rem,4.4vw,4.25rem)]`}>
              <span>See every step<br />your agent takes.</span>
              <ArrowRight className="size-10 shrink-0 transition-transform group-hover:translate-x-2" aria-hidden="true" />
            </span>
          </Link>
          <News className={`col-span-2 lg:col-span-3 ${cell}`} />
          <nav aria-label="Footer" className="contents">
            {FOOTER_GROUPS.map(([title], i) => (
              <div key={title} className={cell}>
                <Group i={i} />
              </div>
            ))}
          </nav>
          <Link href="/docs" className={`group flex flex-col justify-between ${cell} hover:bg-[#eceae3] hover:text-[#090909]`}>
            <span className={`text-white/50 group-hover:text-[#090909]/60 ${mono}`}>New here?</span>
            <span className="flex items-end justify-between font-pixel text-2xl leading-none tracking-[-0.05em]">
              Read<br />the docs <ArrowUpRight className="size-6" aria-hidden="true" />
            </span>
          </Link>
          <div className="col-span-2 bg-[#090909] p-6 md:p-10 lg:col-span-6">
            <PixelWordmark />
          </div>
        </div>
        <div className="mt-8">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Route: the left half is a map of steps with a lit signal travelling through it; the right half lists the site as five big rows. */
export function FooterRoute() {
  return (
    <footer className={shell}>
      <div className="grid border-b border-white/15 lg:grid-cols-2">
        <div className="relative min-h-[420px] border-white/15 lg:border-r">
          <PixelArt paint={paintGraph} w={420} h={330} label="A map of steps with a lit signal travelling through it" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-[linear-gradient(to_top,#090909_55%,transparent)] p-5 pt-24 md:p-8 md:pt-24">
            <p className={`${HEAD} text-[clamp(2.25rem,3.8vw,3.75rem)]`}>See every step<br />your agent takes.</p>
            <Buttons className="mt-6" />
          </div>
        </div>
        <nav aria-label="Footer">
          {FOOTER_GROUPS.map(([title, links], i) => (
            <div key={title} className="group border-b border-white/15 px-5 py-5 last:border-b-0 md:px-8">
              <p className="flex items-baseline gap-4">
                <span className={`text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                <span className="font-pixel text-[clamp(1.75rem,2.6vw,2.5rem)] leading-none tracking-[-0.06em] transition-colors group-hover:text-[#f4d44d]">{title}</span>
              </p>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 pl-8 text-sm text-white/60">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="leading-7 underline-offset-4 hover:text-white hover:underline">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className={`${box} pt-10`}>
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.6fr]">
          <News />
          <PixelWordmark />
        </div>
        <div className="mt-10">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Poster: the headline is set as big as the page allows, with streams of pixels flowing straight through the words. */
export function FooterPoster() {
  return (
    <footer className={shell}>
      <div className="relative border-b border-white/15">
        <PixelArt paint={paintFlow} w={720} h={300} label="Lines of pixels streaming to one lit point" className="absolute inset-0 size-full opacity-70" />
        <div className={`${box} pointer-events-none relative py-16 md:py-24`}>
          <p className={`${HEAD} text-[clamp(3.25rem,11.5vw,11.5rem)] [text-shadow:0_0_24px_#090909,0_0_8px_#090909]`}>
            See every<br />step<span className="text-[#f4d44d]">.</span>
          </p>
          <div className="pointer-events-auto mt-8 flex flex-wrap items-center gap-6">
            <Buttons />
            <p className="max-w-xs text-white/70">Your agent took 200 steps. Find the one that went wrong.</p>
          </div>
        </div>
      </div>
      <div className={`${box} pt-12`}>
        <div className="grid gap-12 lg:grid-cols-[1fr_2.2fr]">
          <News />
          <Cols />
        </div>
        <PixelWordmark className="mb-8 mt-14" />
        <Legal />
      </div>
    </footer>
  );
}

function Wired({ i, side }: { i: number; side: "left" | "right" }) {
  const [title, links] = FOOTER_GROUPS[i];
  const right = side === "right";
  return (
    <div className={right ? "lg:text-right" : ""}>
      <p className={`flex items-center gap-3 text-white/50 ${mono} ${right ? "lg:flex-row-reverse" : ""}`}>
        <span>
          <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
        </span>
        <span className="hidden h-px flex-1 bg-[repeating-linear-gradient(to_right,rgba(236,234,227,0.45)_0_2px,transparent_2px_6px)] lg:block" aria-hidden="true" />
        <span className="hidden size-2 bg-[#f4d44d] lg:block" aria-hidden="true" />
      </p>
      <ul className="mt-3 grid gap-0.5">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-sm leading-7 text-white/65 transition-colors hover:text-[#f4d44d] lg:leading-6">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Wired city: the city you picked, grown bigger, with a dotted line running from each group of links into it. */
export function FooterWired() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-10`}>
        <nav aria-label="Footer" className="grid grid-cols-2 items-center gap-x-6 gap-y-10 lg:grid-cols-[1fr_minmax(0,700px)_1fr] lg:gap-0">
          <div className="col-span-2 lg:order-2 lg:col-span-1">
            <PixelArt paint={paintCity} w={480} h={340} label="A pixel city whose towers rise and sink" />
          </div>
          <div className="contents lg:order-1 lg:grid lg:gap-14">
            <Wired i={0} side="left" />
            <Wired i={1} side="left" />
          </div>
          <div className="contents lg:order-3 lg:grid lg:gap-14">
            <Wired i={2} side="right" />
            <Wired i={3} side="right" />
          </div>
        </nav>
        <div className="mt-6 flex flex-col items-center gap-6 text-center">
          <p className={`${HEAD} text-[clamp(2.25rem,5vw,4.75rem)]`}>See every step your agent takes.</p>
          <Buttons className="justify-center" />
        </div>
        <ul className="mt-14 grid grid-cols-2 border-y border-white/15 sm:grid-cols-3 lg:grid-cols-6">
          {FOOTER_GROUPS[4][1].map(([label, href]) => (
            <li key={href} className="border-white/15 lg:border-r lg:last:border-r-0">
              <Link href={href} className="flex h-16 items-center justify-center font-pixel text-2xl tracking-[-0.05em] text-[#eceae3]/80 transition-colors hover:bg-[#f4d44d] hover:text-[#090909]">{label}</Link>
            </li>
          ))}
        </ul>
        <div className="mt-12 grid items-center gap-10 lg:grid-cols-[1fr_1.6fr]">
          <News />
          <PixelWordmark />
        </div>
        <div className="mt-10">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Crown: the big logo comes first, then a band where the steps of a run fill in, then the links and the sign-off. */
export function FooterCrown() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-14`}>
        <PixelWordmark />
      </div>
      <div className="relative mt-10 border-y border-white/15">
        <PixelArt paint={paintBars} w={720} h={110} label="The steps of a run filling in one after another" className="block w-full" />
        <p className={`absolute left-5 top-3 bg-[#090909] px-2 py-1 text-white/60 md:left-8 ${mono}`}>
          <span className="mr-2 inline-block size-1.5 bg-[#f4d44d]" aria-hidden="true" />
          A run, step by step
        </p>
      </div>
      <div className={`${box} pt-12`}>
        <Cols />
        <div className="mt-14 grid gap-px border border-white/15 bg-white/15 lg:grid-cols-2">
          <div className="grid content-between gap-6 bg-[#090909] p-6 md:p-8">
            <p className={`${HEAD} text-[clamp(2rem,3.4vw,3.25rem)]`}>See every step<br />your agent takes.</p>
            <Buttons />
          </div>
          <News className="bg-[#090909] p-6 md:p-8" />
        </div>
        <div className="mt-8">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

export const FOOTER_GRAND = [FooterPeaks, FooterShore, FooterSwitch, FooterPlanet, FooterExhibit, FooterTiles, FooterRoute, FooterPoster, FooterWired, FooterCrown];
