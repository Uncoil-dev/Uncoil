"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { FOOTER_GROUPS } from "../links";
import { BIG, Legal, SMALL } from "./footer-takes";
import { PixelWordmark } from "./pixel-wordmark";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const box = "mx-auto max-w-[1440px] px-5 md:px-8";
const ALL = [...BIG, ...SMALL];

/** The small lockup at its native size, so one logo pixel is one screen pixel. */
function SmallLogo({ light = false, className = "" }: { light?: boolean; className?: string }) {
  return <Image src={`/logos/uncoil/uncoil-logo-crisp-on-${light ? "light" : "dark"}.svg`} alt="Uncoil" width={204} height={38} unoptimized className={`block h-[38px] w-[204px] max-w-none ${className}`} />;
}

/** Stripes: five full-width rows, one per group. The row you point at turns solid yellow. */
export function FooterStripes() {
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <nav aria-label="Footer" className="border-t border-white/15">
        {FOOTER_GROUPS.map(([title, links], i) => (
          <div key={title} className="group border-b border-white/15 transition-colors duration-200 focus-within:bg-[#f4d44d] focus-within:text-[#090909] hover:bg-[#f4d44d] hover:text-[#090909]">
            <div className={`${box} flex flex-wrap items-center gap-x-10 gap-y-3 py-5`}>
              <span className={`w-8 text-[#f4d44d] group-focus-within:text-[#090909] group-hover:text-[#090909] ${mono}`}>0{i + 1}</span>
              <p className="w-[min(100%,26rem)] font-pixel text-[clamp(2.5rem,4.6vw,4.5rem)] leading-none tracking-[-0.06em]">{title}</p>
              <ul className="flex flex-1 flex-wrap justify-end gap-x-7 gap-y-1 text-[15px]">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="text-[#eceae3]/60 underline-offset-4 hover:underline group-focus-within:text-[#090909] group-hover:text-[#090909]">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </nav>
      <div className={box}>
        <div className="flex flex-wrap items-center justify-between gap-6 py-10">
          <SmallLogo />
          <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
        <Legal />
      </div>
    </footer>
  );
}

/** Receipt: the site map printed as a paper receipt for a finished run, sitting on the dark page. */
export function FooterReceipt() {
  return (
    <footer className="overflow-hidden bg-[#090909] text-[#eceae3]">
      <div className={`${box} grid items-end gap-12 pt-20 lg:grid-cols-[1fr_auto]`}>
        <div className="pb-16">
          <p className={`flex items-center gap-2 text-white/50 ${mono}`}>
            <span className="size-1.5 bg-[#f4d44d]" aria-hidden="true" />
            End of page
          </p>
          <p className="mt-6 font-pixel text-[clamp(3rem,7vw,7rem)] leading-[0.86] tracking-[-0.06em]">
            Run<br />complete<span className="text-[#f4d44d]">.</span>
          </p>
          <p className="mt-6 max-w-sm text-lg leading-7 text-white/60">Here is the whole site, itemised. Your own runs get the same treatment.</p>
        </div>
        <nav aria-label="Footer" className="w-[min(100%,25rem)] -rotate-2 bg-[#eceae3] px-7 pb-8 pt-9 font-mono text-[13px] text-[#090909] shadow-[12px_12px_0_#f4d44d] lg:mr-16">
          <SmallLogo light className="mx-auto" />
          <p className="mt-4 border-y border-dashed border-[#090909]/40 py-2 text-center text-[11px] uppercase tracking-[0.14em]">Site map · {ALL.length} items</p>
          <ul className="mt-3">
            {ALL.map(([label, href], i) => (
              <li key={href}>
                <Link href={href} className="flex items-baseline gap-2 py-[3px] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:bg-[#090909] focus-visible:text-[#eceae3]">
                  <span>{label}</span>
                  <span className="flex-1 border-b border-dotted border-current opacity-40" aria-hidden="true" />
                  <span>{String(i + 1).padStart(2, "0")}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-dashed border-[#090909]/40 pt-3 text-[11px] uppercase tracking-[0.14em]">
            <span>Free to start</span>
            <span>No card</span>
          </p>
          <Link href={appHref("/sign-up")} className="mt-4 flex h-12 items-center justify-center gap-3 bg-[#090909] text-[11px] uppercase tracking-[0.14em] text-[#eceae3] hover:bg-[#f4d44d] hover:text-[#090909]">
            Start free <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </nav>
      </div>
      <div className={`${box} relative z-10 -mt-6 bg-[#090909]`}>
        <Legal />
      </div>
    </footer>
  );
}

function Band({ text, reverse = false, className = "" }: { text: string; reverse?: boolean; className?: string }) {
  return (
    <div className={`flex w-max animate-[chromeMarquee_38s_linear_infinite] whitespace-nowrap motion-reduce:animate-none ${className}`} style={reverse ? { animationDirection: "reverse" } : undefined} aria-hidden="true">
      {[0, 1].map((k) => (
        <span key={k} className="flex shrink-0">
          {[0, 1, 2, 3].map((j) => (
            <span key={j} className="flex items-center">
              {text}
              <span className="mx-[0.5em] inline-block size-[0.28em] bg-[#f4d44d]" />
            </span>
          ))}
        </span>
      ))}
    </div>
  );
}

/** Ticker: two huge lines of type slide past each other, and the links are one quiet row underneath. */
export function FooterTicker() {
  return (
    <footer className="overflow-hidden bg-[#090909] text-[#eceae3]">
      <Link href={appHref("/sign-up")} aria-label="Start free" className="group block border-y border-white/15 py-8 font-pixel text-[clamp(4rem,11vw,11rem)] leading-[0.95] tracking-[-0.06em]">
        <Band text="Start free" className="transition-colors group-hover:text-[#f4d44d]" />
        <Band text="First trace in five minutes" reverse className="text-transparent [-webkit-text-stroke:1.5px_rgba(236,234,227,0.45)]" />
      </Link>
      <div className={box}>
        <nav aria-label="Footer" className="flex flex-wrap items-center justify-between gap-x-10 gap-y-6 py-10">
          <SmallLogo />
          <ul className={`flex flex-1 flex-wrap justify-end gap-x-7 gap-y-3 text-white/60 ${mono}`}>
            {ALL.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className="transition-colors hover:text-[#f4d44d]">{label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <Legal />
      </div>
    </footer>
  );
}

/** Blocks: a wall of square tiles. The logo and the start button take the big tiles, each page gets a small one. */
export function FooterBlocks() {
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <div className={`${box} pt-16`}>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-px border border-white/15 bg-white/15 md:grid-cols-4 lg:grid-cols-6">
          <div className="col-span-2 flex items-center bg-[#090909] p-6 md:col-span-4 md:row-span-2">
            <PixelWordmark className="w-full" />
          </div>
          <Link href={appHref("/sign-up")} className="group col-span-2 row-span-2 flex min-h-[220px] flex-col justify-between bg-[#f4d44d] p-6 text-[#090909] transition-colors hover:bg-[#fff4b5]">
            <span className={mono}>First trace in five minutes</span>
            <span className="flex items-end justify-between font-pixel text-[clamp(2.5rem,4vw,4rem)] leading-[0.9] tracking-[-0.06em]">
              <span>Start<br />free</span>
              <ArrowRight className="size-10 transition-transform group-hover:translate-x-2" aria-hidden="true" />
            </span>
          </Link>
          {ALL.slice(0, 12).map(([label, href], i) => (
            <Link key={href} href={href} className="group flex h-[120px] flex-col justify-between bg-[#090909] p-4 transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:bg-[#eceae3] focus-visible:text-[#090909]">
              <span className="flex items-center justify-between">
                <span className={`text-[#f4d44d] group-hover:text-[#090909] group-focus-visible:text-[#090909] ${mono}`}>{String(i + 1).padStart(2, "0")}</span>
                <ArrowUpRight className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
              </span>
              <span className="font-pixel text-2xl leading-none tracking-[-0.05em]">{label}</span>
            </Link>
          ))}
        </nav>
        <div className="mt-10">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

function Group({ title, links, i }: { title: string; links: readonly (readonly [string, string])[]; i: number }) {
  return (
    <div>
      <p className={`text-white/50 ${mono}`}>
        <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
      </p>
      <ul className="mt-3 grid gap-0.5">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className="text-sm leading-6 text-white/65 transition-colors hover:text-[#f4d44d]">{label}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const cols = "grid grid-cols-[240px_repeat(5,minmax(0,1fr))]";

/** Spine: one line runs across the footer from the logo, and the groups hang off it above and below, like bones on a fish. */
export function FooterSpine() {
  return (
    <footer className="bg-[#090909] text-[#eceae3]">
      <div className={`${box} pt-16`}>
        <nav aria-label="Footer" className="hidden lg:block">
          <div className={cols}>
            <span />
            {FOOTER_GROUPS.map(([title, links], i) => (
              <div key={title} className={`h-[200px] border-l pl-5 ${i % 2 ? "border-[#eceae3]/25" : "border-transparent"}`}>
                {i % 2 === 1 && <Group title={title} links={links} i={i} />}
              </div>
            ))}
          </div>
          <div className="relative flex h-12 items-center">
            <span className="absolute inset-x-0 top-1/2 h-px bg-[#eceae3]/25" aria-hidden="true" />
            <span className="relative bg-[#090909] pr-5">
              <SmallLogo />
            </span>
            <div className={`absolute inset-0 ${cols}`} aria-hidden="true">
              <span />
              {FOOTER_GROUPS.map(([title]) => (
                <span key={title} className="relative">
                  <span className="absolute -left-[4px] top-1/2 size-2 -translate-y-1/2 bg-[#f4d44d]" />
                </span>
              ))}
            </div>
          </div>
          <div className={cols}>
            <span />
            {FOOTER_GROUPS.map(([title, links], i) => (
              <div key={title} className={`h-[200px] border-l pl-5 pt-5 ${i % 2 ? "border-transparent" : "border-[#eceae3]/25"}`}>
                {i % 2 === 0 && <Group title={title} links={links} i={i} />}
              </div>
            ))}
          </div>
        </nav>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-8 lg:hidden">
          {FOOTER_GROUPS.map(([title, links], i) => (
            <Group key={title} title={title} links={links} i={i} />
          ))}
        </nav>
        <div className="mt-12">
          <Legal />
        </div>
      </div>
    </footer>
  );
}
