"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { FINE_PRINT, FOOTER_GROUPS, LOGO_SOURCE } from "./links";
import { PixelField } from "./pixel-field";

const mono = "font-mono uppercase tracking-[0.14em]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const pad = (n: number) => String(n).padStart(2, "0");

export function FinePrint() {
  return (
    <div className={`flex flex-col gap-5 border-t border-[#eceae3]/15 py-7 text-[10px] text-[#eceae3]/55 md:flex-row md:items-center md:justify-between lg:pr-20 ${mono}`}>
      <span className="grid gap-1">
        <span>© {new Date().getFullYear()} Uncoil</span>
        <span className="normal-case tracking-normal">
          formerly Tracify – not affiliated with Tracify GmbH (
          <a href="https://tracify.ai/" target="_blank" rel="noopener noreferrer" className="underline decoration-[#f4d44d]/60 underline-offset-2 hover:text-[#eceae3]">tracify.ai</a>)
        </span>
      </span>
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {FINE_PRINT.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className={`inline-flex min-h-8 items-center gap-1 hover:text-[#eceae3] ${ring}`}>
              {label}
              {href === "/status" && <ArrowUpRight className="size-3" aria-hidden="true" />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StartFree() {
  return (
    <Link href={appHref("/sign-up")} className={`group inline-flex h-12 w-fit items-center gap-3 bg-[#f4d44d] px-6 text-[11px] text-[#090909] hover:bg-[#fff4b5] ${mono} ${ring}`}>
      Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </Link>
  );
}

const shell = "relative isolate overflow-hidden bg-[#090909] text-[#eceae3]";
const wrap = "mx-auto max-w-[1440px] px-5 md:px-10";

/** Footer 2, Logo first: the pixel logo opens the footer at full width, then one quiet row of links. */
export function FooterLogoFirst() {
  return (
    <footer className={shell}>
      <div className={`${wrap} pt-20`}>
        <PixelField source={LOGO_SOURCE} cols={204} label="Uncoil" />
        <div className="mt-14 flex flex-wrap items-center justify-between gap-6 border-y border-[#eceae3]/15 py-6">
          <p className="max-w-md text-lg leading-7 text-[#eceae3]/80">Trace every agent run. Find the step that broke. Check the fix.</p>
          <StartFree />
        </div>
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 md:grid-cols-5">
          {FOOTER_GROUPS.map(([title, links]) => (
            <div key={title}>
              <p className={`${mono} text-[10px] text-[#f4d44d]`}>{title}</p>
              <ul className="mt-4 grid gap-1">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className={`inline-flex min-h-8 items-center text-[15px] text-[#eceae3]/65 transition-colors hover:text-[#eceae3] ${ring}`}>{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <FinePrint />
      </div>
    </footer>
  );
}

/** Footer 3, Waterfall: each group is one span on a run, offset in time; the links sit on it and the span fills yellow while you are in the group. */
export function FooterWaterfall() {
  const [lit, setLit] = useState<number | null>(null);
  return (
    <footer className={shell}>
      <div className={`${wrap} pt-24`}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <p className="font-pixel text-[clamp(2.5rem,6vw,5.5rem)] leading-[0.9] tracking-[-0.06em]">One map per run.</p>
          <StartFree />
        </div>
        <div className={`${mono} mt-16 flex justify-between border-b border-[#eceae3]/15 pb-3 text-[10px] text-[#eceae3]/40 md:ml-[200px]`}>
          <span>0 ms</span>
          <span>run · uncoil.dev</span>
          <span>412 ms</span>
        </div>
        <nav aria-label="Footer">
          {FOOTER_GROUPS.map(([title, links], i) => (
            <div key={title} onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)} className="grid gap-3 border-b border-[#eceae3]/10 py-5 md:grid-cols-[200px_minmax(0,1fr)]">
              <p className={`${mono} text-[10px] ${lit === i ? "text-[#eceae3]" : "text-[#eceae3]/45"}`}>
                <span className="text-[#f4d44d]">{pad(i + 1)}</span> / {title}
              </p>
              <div>
                <div className="relative mb-3 hidden h-[6px] md:block" aria-hidden="true">
                  <span
                    className="absolute top-0 h-[6px] transition-all duration-500 ease-[cubic-bezier(.16,1,.3,1)]"
                    style={{ left: `${i * 16}%`, width: lit === i ? "40%" : "30%", background: lit === i ? "#f4d44d" : "repeating-linear-gradient(90deg,rgb(236 234 227 / .55) 0 3px,transparent 3px 4px)" }}
                  />
                </div>
                <ul className="flex flex-wrap gap-x-7 gap-y-1">
                  {links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href} className={`inline-flex min-h-8 items-center text-[15px] text-[#eceae3]/65 hover:text-[#f4d44d] ${ring}`}>{label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </nav>
        <div className="mt-16 w-[min(100%,560px)]">
          <PixelField source={LOGO_SOURCE} cols={204} label="Uncoil" />
        </div>
        <div className="mt-10">
          <FinePrint />
        </div>
      </div>
    </footer>
  );
}

/** Footer 4, Statement: a huge closing line on the left, every link as one compact index on the right. */
export function FooterStatement() {
  return (
    <footer className={shell}>
      <div className={`${wrap} pt-24`}>
        <div className="grid gap-16 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="flex flex-col justify-between gap-10">
            <p className="font-pixel text-[clamp(3.25rem,8vw,8rem)] leading-[0.84] tracking-[-0.07em]">
              Stop
              <br />
              guessing.
              <br />
              <span className="text-[#f4d44d]">Start tracing.</span>
            </p>
            <StartFree />
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-3">
            {FOOTER_GROUPS.map(([title, links], i) => (
              <div key={title} className="border-t border-[#eceae3]/20 pt-4">
                <p className={`${mono} flex justify-between text-[10px] text-[#eceae3]/45`}>
                  {title}
                  <span className="text-[#f4d44d]">{pad(i + 1)}</span>
                </p>
                <ul className="mt-3 grid">
                  {links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href} className={`group flex min-h-8 items-center justify-between text-[14.5px] text-[#eceae3]/65 hover:text-[#eceae3] ${ring}`}>
                        {label}
                        <ArrowUpRight className="size-3.5 text-[#f4d44d] opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="mt-24">
          <PixelField source={LOGO_SOURCE} cols={204} crumble label="Uncoil" />
        </div>
        <div className="mt-10">
          <FinePrint />
        </div>
      </div>
    </footer>
  );
}

/** Footer 5, Run log: the footer reads as a finished run, one log line per group, ending in a clean result. */
export function FooterRunLog() {
  const [lit, setLit] = useState<number | null>(null);
  return (
    <footer className={shell}>
      <div className={`${wrap} pt-24`}>
        <div className="border border-[#eceae3]/15">
          <p className={`${mono} flex items-center justify-between border-b border-[#eceae3]/15 px-5 py-3 text-[10px] text-[#eceae3]/45`}>
            <span className="flex items-center gap-2">
              <span className="size-1.5 bg-[#f4d44d]" aria-hidden="true" />
              run_uncoil_dev · sitemap
            </span>
            <span>5 steps · 30 pages · 0 errors</span>
          </p>
          <nav aria-label="Footer" className="font-mono text-[13px]">
            {FOOTER_GROUPS.map(([title, links], i) => (
              <div key={title} onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)} className={`grid gap-2 border-b border-[#eceae3]/10 px-5 py-4 md:grid-cols-[90px_190px_minmax(0,1fr)] ${lit === i ? "bg-[#eceae3]/[0.03]" : ""}`}>
                <span className="text-[#eceae3]/35">+{pad(i * 82)}ms</span>
                <span className={lit === i ? "text-[#f4d44d]" : "text-[#eceae3]/80"}>
                  <span className={lit === i ? "" : "text-[#f4d44d]"}>✓</span> {title.toLowerCase().replace(" ", "_")}
                </span>
                <ul className="flex flex-wrap gap-x-6 gap-y-1">
                  {links.map(([label, href]) => (
                    <li key={href}>
                      <Link href={href} className={`inline-flex min-h-7 items-center font-sans text-[14.5px] text-[#eceae3]/60 underline-offset-4 hover:text-[#eceae3] hover:underline hover:decoration-[#f4d44d] ${ring}`}>{label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="flex flex-wrap items-center justify-between gap-6 px-5 py-6">
            <p className="font-pixel text-[clamp(1.75rem,3.4vw,3rem)] leading-none tracking-[-0.05em]">
              Run finished. <span className="text-[#f4d44d]">Yours next?</span>
            </p>
            <StartFree />
          </div>
        </div>
        <div className="mt-20">
          <PixelField source={LOGO_SOURCE} cols={204} label="Uncoil" />
        </div>
        <div className="mt-10">
          <FinePrint />
        </div>
      </div>
    </footer>
  );
}
