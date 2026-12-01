"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { FOOTER_GROUPS } from "../links";
import { Legal } from "./footer-takes";
import { LogoForm } from "./logo-form";
import { PixelArt, paintBlob, paintCoil, paintCube, paintRings, paintWind } from "./pixel-art";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const box = "mx-auto max-w-[1440px] px-5 md:px-8";
const shell = "[overflow:clip] bg-[#090909] text-[#eceae3]";
const head = "font-pixel leading-[0.9] tracking-[-0.06em]";
const cover = "absolute inset-0 size-full object-cover";

function Links({ className = "grid-cols-2 md:grid-cols-5" }: { className?: string }) {
  return (
    <nav aria-label="Footer" className={`grid gap-x-6 gap-y-8 ${className}`}>
      {FOOTER_GROUPS.map(([title, links], i) => (
        <div key={title}>
          <p className={`text-white/50 ${mono}`}>
            <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
          </p>
          <ul className="mt-3">
            {links.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className="text-sm leading-7 text-white/65 transition-colors hover:text-[#f4d44d] lg:leading-6">{label}</Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Start({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-wrap gap-3 ${className}`}>
      <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
        Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <Link href="/docs" className={`inline-flex h-12 items-center border border-white/25 bg-[#090909]/60 px-6 hover:bg-white hover:text-black ${mono}`}>
        Read the docs
      </Link>
    </div>
  );
}

function Letter({ className = "" }: { className?: string }) {
  return (
    <div className={`grid content-start gap-3 ${className}`}>
      <p className={`text-white/50 ${mono}`}>The dispatch · one email a month</p>
      <p className="max-w-md text-lg leading-7 text-white/85">Notes on debugging agents, plus what shipped.</p>
      <NewsletterCapture />
    </div>
  );
}

/** Uncoil: a tight coil loosens into one straight lit line right across the page, with the headline set huge on top of it. */
export function FooterUncoil() {
  return (
    <footer className={shell}>
      <div className="relative border-b border-white/15">
        <PixelArt paint={paintCoil} w={720} h={230} label="A coil of dots loosening into one straight lit line" className={`${cover} opacity-80`} />
        <div className={`${box} pointer-events-none relative grid items-end gap-10 py-14 lg:grid-cols-[1.5fr_1fr] lg:py-20`}>
          <div>
            <p className={`${head} text-[clamp(3.25rem,9.5vw,9.5rem)] [text-shadow:0_0_24px_#090909,0_0_8px_#090909]`}>
              Uncoil<br />every run<span className="text-[#f4d44d]">.</span>
            </p>
            <Start className="pointer-events-auto mt-8" />
          </div>
          <Letter className="pointer-events-auto border border-white/20 bg-[#090909]/85 p-6" />
        </div>
      </div>
      <div className={`${box} pt-10`}>
        <Links />
        <LogoForm className="mb-6 mt-10" />
        <Legal />
      </div>
    </footer>
  );
}

const cell = "bg-[#090909] p-6 md:p-7";

/** Grid: a tall yellow start box, a window of drifting shaded shapes, the newsletter, the links and the logo, each in its own box. */
export function FooterGrid() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-12`}>
        <div className="grid gap-px border border-white/15 bg-white/15 lg:grid-cols-12">
          <Link href={appHref("/sign-up")} className="group flex min-h-[260px] flex-col justify-between bg-[#f4d44d] p-6 text-[#090909] transition-colors hover:bg-[#fff4b5] md:p-7 lg:col-span-4 lg:row-span-2">
            <span className={`flex items-center justify-between ${mono}`}>
              Free to start <ArrowUpRight className="size-6 transition-transform group-hover:-translate-y-1 group-hover:translate-x-1" aria-hidden="true" />
            </span>
            <span>
              <span className={`block ${head} text-[clamp(3rem,5.4vw,5.5rem)]`}>See<br />every<br />step.</span>
              <span className="mt-5 block max-w-xs text-[15px] leading-6 text-[#090909]/75">First trace in five minutes. No card.</span>
            </span>
          </Link>
          <div className="relative min-h-[220px] bg-[#090909] lg:col-span-5">
            <PixelArt paint={paintBlob} w={420} h={220} label="Soft shapes drifting, drawn in coarse dots" className={cover} />
          </div>
          <Letter className={`lg:col-span-3 ${cell}`} />
          <div className={`lg:col-span-8 ${cell}`}>
            <Links />
          </div>
          <div className="bg-[#090909] p-6 md:px-10 md:py-8 lg:col-span-12">
            <LogoForm />
          </div>
        </div>
        <div className="mt-6">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Block: a big box of dotted lines turns slowly off the right edge of the page, and the words and links hold the left. */
export function FooterBlock() {
  return (
    <footer className={shell}>
      <div className={`${box} pt-12`}>
        <div className="grid items-center gap-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <p className={`${head} text-[clamp(2.75rem,5.2vw,5.25rem)]`}>See every step<br />your agent takes.</p>
            <Start className="mt-7" />
            <div className="mt-10 border-t border-white/15 pt-8">
              <Links />
            </div>
          </div>
          <div className="order-first mx-auto w-[min(100%,22rem)] lg:order-none lg:-mr-[38%] lg:w-[138%] lg:max-w-none">
            <PixelArt paint={paintCube} w={420} h={420} label="A box of dotted lines turning, with a lit box inside" />
          </div>
        </div>
        <div className="relative mt-8 grid items-center gap-8 border-t border-white/15 bg-[#090909] pt-8 lg:grid-cols-[1fr_1.7fr]">
          <Letter />
          <LogoForm />
        </div>
        <div className="mt-8">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Gust: short and wide. The logo forms on a field of wind, and everything else fits in one row under it. */
export function FooterGust() {
  return (
    <footer className={shell}>
      <div className="relative border-b border-white/15">
        <PixelArt paint={paintWind} w={720} h={200} label="Wind drawn as thousands of short strokes" className={`${cover} opacity-35`} />
        <div className={`${box} pointer-events-none relative py-10`}>
          <div className="pointer-events-auto mx-auto max-w-[1100px]">
            <LogoForm />
          </div>
        </div>
      </div>
      <div className={`${box} pt-10`}>
        <div className="grid gap-10 lg:grid-cols-[1.1fr_2.2fr_1fr]">
          <div>
            <p className={`${head} text-[clamp(2rem,2.8vw,2.75rem)]`}>See every step<br />your agent takes.</p>
            <Start className="mt-6" />
          </div>
          <Links />
          <Letter />
        </div>
        <div className="mt-10">
          <Legal />
        </div>
      </div>
    </footer>
  );
}

/** Signal: everything is centred on rings spreading out from one point, like a sonar ping. The links run as five quiet lines under it. */
export function FooterSignal() {
  return (
    <footer className={shell}>
      <div className="relative">
        <PixelArt paint={paintRings} w={720} h={300} label="Rings of dots spreading from one point" className={cover} />
        <span className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(9,9,9,0.6)_0%,rgba(9,9,9,0)_45%),linear-gradient(to_top,#090909,transparent_30%)]" aria-hidden="true" />
        <div className={`${box} pointer-events-none relative flex flex-col items-center gap-7 py-16 text-center lg:py-24`}>
          <p className={`text-[#f4d44d] ${mono}`}>End of page · start of your first trace</p>
          <p className={`${head} text-[clamp(2.75rem,7vw,7rem)]`}>See every step<br />your agent takes.</p>
          <Start className="pointer-events-auto justify-center" />
        </div>
      </div>
      <div className={box}>
        <nav aria-label="Footer" className="border-y border-white/15">
          {FOOTER_GROUPS.map(([title, links], i) => (
            <div key={title} className="flex flex-col gap-2 border-b border-white/10 py-3 last:border-b-0 md:flex-row md:items-center md:justify-center md:gap-8">
              <p className={`text-white/50 md:w-36 md:text-right ${mono}`}>
                <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
              </p>
              <ul className="flex flex-wrap gap-x-6 gap-y-1 md:w-[46rem]">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className="text-sm leading-7 text-white/65 transition-colors hover:text-[#f4d44d]">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="grid items-center gap-8 py-10 lg:grid-cols-[1fr_1.7fr]">
          <Letter />
          <LogoForm />
        </div>
        <Legal />
      </div>
    </footer>
  );
}

export const FOOTER_FRESH = [FooterUncoil, FooterGrid, FooterBlock, FooterGust, FooterSignal];
