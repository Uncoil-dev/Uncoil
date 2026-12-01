"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { NewsletterCapture } from "@/components/marketing/newsletter-capture";
import { FINE_PRINT, FOOTER_GROUPS, LOGO_SOURCE } from "./links";
import { PixelField } from "./pixel-field";

const mono = "font-mono uppercase tracking-[0.14em]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

/**
 * Night footer. The links hang off one trace line: a node per group, and a yellow line that runs
 * down to whichever link the pointer is on. The Dissolve logo closes the page, drawn as pixels
 * that gather when it scrolls in and lift away from the pointer.
 */
export function FooterTrace() {
  const [reach, setReach] = useState<{ col: number; y: number } | null>(null);
  const [lit, setLit] = useState<number | null>(null);
  const cols = useRef<(HTMLDivElement | null)[]>([]);
  const year = new Date().getFullYear();

  return (
    <footer className="relative isolate overflow-hidden bg-[#090909] text-[#eceae3]">
      <div className="mx-auto max-w-[1440px] px-5 pt-24 md:px-10 md:pt-32">
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <p className="font-pixel text-[clamp(3rem,8.4vw,8.5rem)] leading-[0.86] tracking-[-0.06em]">
            Find the step
            <br />
            <span className="text-[#f4d44d]">that broke.</span>
          </p>
          <div className="grid gap-5 md:w-[360px]">
            <div className="flex flex-wrap gap-3">
              <Link href={appHref("/sign-up")} className={`group inline-flex h-12 items-center gap-3 bg-[#f4d44d] px-6 text-[11px] text-[#090909] hover:bg-[#fff4b5] ${mono} ${ring}`}>
                Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              <Link href="/docs" className={`inline-flex h-12 items-center border border-[#eceae3]/30 px-6 text-[11px] hover:border-[#eceae3] ${mono} ${ring}`}>
                Read the docs
              </Link>
            </div>
            <div className="grid gap-2">
              <p className={`${mono} text-[10px] text-[#eceae3]/50`}>One email a month · what shipped</p>
              <NewsletterCapture />
            </div>
          </div>
        </div>

        <nav aria-label="Footer" className="relative mt-24 md:mt-32">
          {/* The run's root line, with the stretch up to the hovered group lit. */}
          <div className="absolute left-0 right-0 top-0 hidden h-px bg-[#eceae3]/20 md:block" aria-hidden="true" />
          <div
            className="absolute left-0 top-0 hidden h-px bg-[#f4d44d] transition-[width] duration-500 ease-[cubic-bezier(.16,1,.3,1)] md:block motion-reduce:transition-none"
            style={{ width: lit === null ? 0 : `${(lit / FOOTER_GROUPS.length) * 100}%` }}
            aria-hidden="true"
          />
          <div className="grid grid-cols-2 gap-x-6 gap-y-12 md:grid-cols-5">
            {FOOTER_GROUPS.map(([title, links], i) => (
              <div
                key={title}
                ref={(el) => {
                  cols.current[i] = el;
                }}
                className="relative pl-5 pt-8"
                onMouseEnter={() => setLit(i)}
                onMouseLeave={() => {
                  setLit(null);
                  setReach(null);
                }}
              >
                <span className={`absolute -left-[3px] -top-[3px] size-[7px] transition-colors ${lit === i ? "bg-[#f4d44d]" : "bg-[#eceae3]/70"}`} aria-hidden="true" />
                <span className="absolute bottom-1 left-0 top-0 w-px bg-[#eceae3]/15" aria-hidden="true" />
                <span
                  className="absolute left-0 top-0 w-px bg-[#f4d44d] transition-[height] duration-300 ease-out motion-reduce:transition-none"
                  style={{ height: reach?.col === i ? reach.y : 0 }}
                  aria-hidden="true"
                />
                <p className={`${mono} text-[10px] text-[#eceae3]/45`}>{title}</p>
                <ul className="mt-5 grid gap-1">
                  {links.map(([label, href]) => (
                    <li key={href} className="relative" onMouseEnter={(e) => setReach({ col: i, y: e.currentTarget.offsetTop + e.currentTarget.offsetHeight / 2 })}>
                      <Link href={href} className={`group flex min-h-9 items-center text-[15px] text-[#eceae3]/70 transition-colors hover:text-[#eceae3] ${ring}`}>
                        <span className="-ml-5 mr-3 h-px w-2 shrink-0 bg-[#eceae3]/25 transition-all group-hover:w-3 group-hover:bg-[#f4d44d]" aria-hidden="true" />
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <div className="mt-28 md:mt-36">
          <PixelField source={LOGO_SOURCE} cols={204} label="Uncoil" />
        </div>

        <div className={`mt-10 flex flex-col gap-5 border-t border-[#eceae3]/15 py-7 text-[10px] text-[#eceae3]/55 md:flex-row md:items-center md:justify-between lg:pr-20 ${mono}`}>
          <span className="grid gap-1">
            <span>© {year} Uncoil</span>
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
      </div>
    </footer>
  );
}
