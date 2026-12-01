"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, ArrowUpRight } from "lucide-react";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { appHref } from "@/lib/app-links";
import { FINE_PRINT, FOOTER_GROUPS } from "../links";
import { PixelWordmark } from "./pixel-wordmark";
import { Tick, TraceRow, TraceSpine } from "./trace-spine";

const mono = "font-mono text-[10px] uppercase tracking-[0.14em]";
const steps = FOOTER_GROUPS.reduce((n, [, links]) => n + links.length, 0);

function Ridges() {
  return (
    <div className="relative h-[14vw] max-h-[220px] min-h-[90px]">
      <Image src="/images/landing/footer-ridges.png" alt="" fill unoptimized sizes="100vw" className="object-cover object-bottom [image-rendering:pixelated]" />
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,#090909_0%,rgba(9,9,9,0)_35%,rgba(9,9,9,0)_70%,#090909_100%)]" />
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <footer className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]">
      <Ridges />
      <div className="mx-auto max-w-[1440px] px-5 md:px-8">{children}</div>
    </footer>
  );
}

function Buttons() {
  return (
    <div className="flex flex-wrap gap-3">
      <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-black hover:bg-[#fff4b5] ${mono}`}>
        Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </Link>
      <Link href="/docs" className={`inline-flex h-12 items-center gap-3 border border-white/25 px-6 hover:bg-white hover:text-black ${mono}`}>
        Read the docs
      </Link>
    </div>
  );
}

function TraceHead({ path = "sitemap", right }: { path?: string; right?: ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-4 border-b border-white/15 px-4 py-3 text-white/45 sm:px-6 ${mono}`}>
      <span className="flex items-center gap-2">
        <span className="size-1.5 animate-pulse bg-[#f4d44d]" aria-hidden="true" />
        trace · uncoil.dev/{path}
      </span>
      <span className="hidden sm:inline">{right ?? `${FOOTER_GROUPS.length} spans · ${steps} steps · 0 errors`}</span>
    </div>
  );
}

export function Legal() {
  return (
    <div className={`relative z-10 flex flex-col gap-4 border-t border-white/15 py-6 text-white/50 md:flex-row md:items-center md:justify-between ${mono}`}>
      <div className="grid gap-1.5">
        <span>© {new Date().getFullYear()} Uncoil</span>
        <span className="normal-case tracking-normal">
          formerly Tracify – not affiliated with Tracify GmbH (
          <a href="https://tracify.ai/" target="_blank" rel="noopener noreferrer" className="underline decoration-[#f4d44d]/60 underline-offset-2 hover:text-white">tracify.ai</a>)
        </span>
      </div>
      <div className="flex flex-wrap gap-5">
        {FINE_PRINT.map(([label, href]) => (
          <Link key={href} href={href} className="hover:text-white">{label}</Link>
        ))}
      </div>
      <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })} className="inline-flex w-fit items-center gap-2 border border-white/25 px-3 py-2 hover:bg-[#f4d44d] hover:text-black">
        Back to top <ArrowUp className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

/** The link columns of the trace map: one column per group, one step per link. */
function Columns({ className = "" }: { className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <span className="pointer-events-none absolute inset-x-0 top-0 hidden h-px bg-white/20 lg:block" aria-hidden="true" />
      <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 lg:grid-cols-5">
        {FOOTER_GROUPS.map(([title, links], i) => (
          <TraceSpine key={title}>
            {(reach) => (
              <>
                <p className={`pt-3 text-white/45 ${mono}`}>
                  <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
                </p>
                <ul className="mt-4 grid gap-0.5">
                  {links.map(([label, href]) => (
                    <li key={href} onMouseEnter={reach} onFocus={reach}>
                      <Link href={href} className="group flex items-center py-1 text-sm text-white/65 transition-colors hover:text-white focus-visible:text-white">
                        <Tick />
                        <span className="min-w-0 flex-1">{label}</span>
                        <ArrowUpRight className="size-3 shrink-0 text-[#f4d44d] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </TraceSpine>
        ))}
      </div>
    </div>
  );
}

/** Take 1: the original footer with the newsletter box and the long link lists removed. */
export function FooterTrim() {
  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-8 border border-white/15 p-6 md:p-10">
        <div>
          <p className={`text-[#f4d44d] ${mono}`}>First trace in five minutes</p>
          <p className="mt-5 font-pixel text-[clamp(2.5rem,4.6vw,4.25rem)] leading-[0.9] tracking-[-0.06em]">One map per run.</p>
        </div>
        <Buttons />
      </div>
      <nav aria-label="Footer" className="border-x border-b border-white/15">
        <TraceHead />
        <Columns className="mx-4 mb-8 mt-10 sm:mx-6" />
      </nav>
      <PixelWordmark className="mb-8 mt-12" />
      <Legal />
    </Shell>
  );
}

/** Take 2: one trace line. Only the group the pointer is on shows its links. */
export function FooterOneLine() {
  const [at, setAt] = useState(0);
  const [title, links] = FOOTER_GROUPS[at];
  return (
    <Shell>
      <div className="flex flex-wrap items-end justify-between gap-8 pb-12">
        <p className="font-pixel text-[clamp(2.5rem,4.6vw,4.25rem)] leading-[0.9] tracking-[-0.06em]">One map per run.</p>
        <Buttons />
      </div>
      <nav aria-label="Footer" className="border border-white/15">
        <TraceHead path={title.toLowerCase().replace(" ", "-")} right={`${links.length} steps · 0 errors`} />
        <div className="px-4 pb-10 pt-10 sm:px-6">
          <TraceRow count={FOOTER_GROUPS.length} at={at}>
            {(i) => (
              <button type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)} aria-pressed={i === at} className={`w-full pb-6 pt-4 text-left transition-colors ${mono} ${i === at ? "text-white" : "text-white/45 hover:text-white"}`}>
                <span className="text-[#f4d44d]">0{i + 1}</span> / {FOOTER_GROUPS[i][0]}
              </button>
            )}
          </TraceRow>
          <ul key={title} className="flex min-h-[2.5rem] flex-wrap content-start gap-x-10 gap-y-2">
            {links.map(([label, href], j) => (
              <li key={href} className="animate-[chromeIn_.45s_cubic-bezier(.16,1,.3,1)_both]" style={{ animationDelay: `${j * 40}ms` }}>
                <Link href={href} className="font-pixel text-[clamp(1.5rem,2.2vw,2rem)] tracking-[-0.05em] text-white/80 transition-colors hover:text-[#f4d44d]">{label}</Link>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <PixelWordmark className="mb-8 mt-12" />
      <Legal />
    </Shell>
  );
}

/** Take 3: the logo leads, then one slim line to start, then the links with no boxes around them. */
export function FooterLogoLed() {
  return (
    <Shell>
      <PixelWordmark className="mb-10" />
      <div className={`flex flex-wrap items-center justify-between gap-6 border-y border-white/15 py-5 text-white/55 ${mono}`}>
        <span className="flex items-center gap-2">
          <span className="size-1.5 animate-pulse bg-[#f4d44d]" aria-hidden="true" />
          One map per run · first trace in five minutes
        </span>
        <Link href={appHref("/sign-up")} className="group inline-flex items-center gap-3 text-[#f4d44d] hover:text-white">
          Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
        </Link>
      </div>
      <nav aria-label="Footer">
        <Columns className="mb-14 mt-14" />
      </nav>
      <Legal />
    </Shell>
  );
}

/** Take 4: two halves. The pitch and newsletter on the left, the links as one vertical trace on the right. */
export function FooterSplit() {
  const [at, setAt] = useState<number | null>(null);
  return (
    <Shell>
      <div className="grid gap-px border border-white/15 bg-white/15 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="flex flex-col justify-between gap-10 bg-[#090909] p-6 md:p-10">
          <div className="grid gap-7">
            <p className={`text-[#f4d44d] ${mono}`}>First trace in five minutes</p>
            <p className="font-pixel text-[clamp(2.75rem,4.6vw,4.25rem)] leading-[0.88] tracking-[-0.06em]">One map<br />per run.</p>
            <Buttons />
          </div>
          <div className="grid gap-3">
            <p className={`text-white/45 ${mono}`}>The dispatch · one email a month</p>
            <NewsletterCapture />
          </div>
        </div>
        <nav aria-label="Footer" className="bg-[#090909]" onMouseLeave={() => setAt(null)}>
          <TraceHead />
          <div className="relative mx-6 my-8 md:mx-10">
            <span className="absolute bottom-6 left-0 top-2 w-px bg-white/15" aria-hidden="true" />
            <span className="absolute left-0 top-2 w-px bg-[#f4d44d] shadow-[0_0_8px_#f4d44d] transition-[height,opacity] duration-300 ease-out motion-reduce:transition-none" style={{ height: `calc(${((at ?? 0) / FOOTER_GROUPS.length) * 100}% + 4px)`, opacity: at === null ? 0 : 1 }} aria-hidden="true" />
            <div className="grid" style={{ gridTemplateRows: `repeat(${FOOTER_GROUPS.length}, minmax(0, 1fr))` }}>
              {FOOTER_GROUPS.map(([title, links], i) => (
                <div key={title} className="relative flex min-h-[4.5rem] flex-col gap-2 pb-5 pl-7 sm:flex-row sm:gap-6" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)}>
                  <span className={`absolute -left-[3.5px] top-[5px] size-2 transition-colors ${at !== null && i <= at ? "bg-[#f4d44d]" : "bg-white/60"} ${at === i ? "shadow-[0_0_12px_#f4d44d]" : ""}`} aria-hidden="true" />
                  <span className={`absolute left-0 top-[8.5px] h-px w-4 transition-colors ${at === i ? "bg-[#f4d44d]" : "bg-white/20"}`} aria-hidden="true" />
                  <p className={`w-32 shrink-0 pt-0.5 transition-colors ${mono} ${at === i ? "text-white" : "text-white/45"}`}>
                    <span className="text-[#f4d44d]">0{i + 1}</span> / {title}
                  </p>
                  <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
                    {links.map(([label, href]) => (
                      <li key={href}>
                        <Link href={href} className="text-white/65 underline-offset-4 transition-colors hover:text-[#f4d44d] hover:underline">{label}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </nav>
      </div>
      <PixelWordmark className="mb-8 mt-12" />
      <Legal />
    </Shell>
  );
}

export const BIG = [
  ["Product", "/product/trace-viewer"],
  ["Docs", "/docs"],
  ["Pricing", "/pricing"],
  ["Blog", "/blog"],
  ["Live demo", appHref("/demo/project")],
] as const;
export const SMALL = [
  ["Integrations", "/integrations"],
  ["Free tools", "/tools"],
  ["Compare", "/compare"],
  ["Quickstart", "/docs/quickstart"],
  ["MCP server", "/docs/mcp-server"],
  ["Changelog", "/changelog"],
  ["Roadmap", "/roadmap"],
  ["Security", "/security"],
  ["About", "/about"],
  ["Contact", "/contact"],
] as const;

/** Take 5: five big links on the trace line, and a single quiet row for the rest. */
export function FooterBigFive() {
  const [at, setAt] = useState<number | null>(null);
  return (
    <Shell>
      <nav aria-label="Footer" className="border border-white/15" onMouseLeave={() => setAt(null)}>
        <TraceHead
          right={
            <Link href={appHref("/sign-up")} className="group inline-flex items-center gap-2 text-[#f4d44d] hover:text-white">
              Start free <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
          }
        />
        <div className="px-4 pb-12 pt-12 sm:px-6">
          <TraceRow count={BIG.length} at={at}>
            {(i) => (
              <Link href={BIG[i][1]} onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} className="group block pr-4 pt-5">
                <span className={`block text-[#f4d44d] ${mono}`}>0{i + 1}</span>
                <span className={`mt-3 block font-pixel text-[clamp(1.75rem,3.6vw,3.5rem)] leading-none tracking-[-0.06em] transition-colors ${at === null || at === i ? "text-[#eceae3]" : "text-[#eceae3]/35"} group-hover:text-[#f4d44d]`}>{BIG[i][0]}</span>
              </Link>
            )}
          </TraceRow>
        </div>
        <ul className={`flex flex-wrap gap-x-8 gap-y-3 border-t border-white/15 px-4 py-5 text-white/50 sm:px-6 ${mono}`}>
          {SMALL.map(([label, href]) => (
            <li key={href}>
              <Link href={href} className="transition-colors hover:text-[#f4d44d]">{label}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <PixelWordmark className="mb-8 mt-12" />
      <Legal />
    </Shell>
  );
}
