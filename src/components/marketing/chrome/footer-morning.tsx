"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { FINE_PRINT, FOOTER_GROUPS, LOGO_SOURCE } from "./links";
import { PixelField } from "./pixel-field";

const mono = "font-mono uppercase tracking-[0.14em]";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#090909]";

/**
 * Morning footer. The homepage story ends in daylight, so the page closes on cream. Each group is
 * a span on one run: its bar sits where the group starts and fills yellow while you are in it. The
 * Dissolve logo runs the full width at the bottom in ink.
 */
export function FooterMorning() {
  const [lit, setLit] = useState<number | null>(null);
  const year = new Date().getFullYear();

  return (
    <footer className="relative isolate overflow-hidden bg-[#eceae3] text-[#090909]">
      <div className="mx-auto max-w-[1440px] px-5 pt-20 md:px-10 md:pt-28">
        <div className="grid gap-8 border-b border-[#090909]/15 pb-14 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <div>
            <p className={`${mono} flex items-center gap-2 text-[10px] text-[#090909]/55`}>
              <span className="size-2 bg-[#f4d44d] outline outline-1 outline-[#090909]" aria-hidden="true" />
              Run finished · 0 errors
            </p>
            <p className="mt-5 font-pixel text-[clamp(2.75rem,6.6vw,6.5rem)] leading-[0.88] tracking-[-0.06em]">Ship the fix before lunch.</p>
          </div>
          <Link href={appHref("/sign-up")} className={`group inline-flex h-14 w-fit items-center gap-3 bg-[#090909] px-7 text-[11px] text-[#eceae3] hover:bg-[#f4d44d] hover:text-[#090909] ${mono} ${ring}`}>
            Start free <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>

        <nav aria-label="Footer" className="mt-12 grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-5">
          {FOOTER_GROUPS.map(([title, links], i) => (
            <div key={title} onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)} onFocus={() => setLit(i)}>
              {/* This group's span on the run. */}
              <div className="relative mb-5 hidden h-2 md:block" aria-hidden="true">
                <div className="absolute inset-x-0 top-1/2 h-px bg-[#090909]/12" />
                <div
                  className={`absolute top-0 h-2 transition-[background-color,transform] duration-300 ${lit === i ? "bg-[#f4d44d] outline outline-1 outline-[#090909]" : "bg-[#090909]/80"}`}
                  style={{ left: `${i * 11}%`, width: "48%" }}
                />
              </div>
              <p className={`${mono} text-[10px] text-[#090909]/50`}>
                <span className="text-[#090909]">0{i + 1}</span> / {title}
              </p>
              <ul className="mt-4 grid gap-0.5">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className={`group inline-flex min-h-9 items-center gap-2 text-[15px] text-[#090909]/70 hover:text-[#090909] ${ring}`}>
                      <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-[position:0_88%] bg-no-repeat transition-[background-size] duration-300 group-hover:bg-[length:100%_45%]">{label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="mt-24 md:mt-32">
          <PixelField source={LOGO_SOURCE} cols={204} tone="ink" label="Uncoil" />
        </div>

        <div className={`mt-8 flex flex-col gap-5 border-t border-[#090909]/15 py-7 text-[10px] text-[#090909]/60 md:flex-row md:items-center md:justify-between lg:pr-20 ${mono}`}>
          <span className="grid gap-1">
            <span>© {year} Uncoil</span>
            <span className="normal-case tracking-normal">
              formerly Tracify – not affiliated with Tracify GmbH (
              <a href="https://tracify.ai/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-[#090909]">tracify.ai</a>)
            </span>
          </span>
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {FINE_PRINT.map(([label, href]) => (
              <li key={href}>
                <Link href={href} className={`inline-flex min-h-8 items-center gap-1 hover:text-[#090909] ${ring}`}>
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
