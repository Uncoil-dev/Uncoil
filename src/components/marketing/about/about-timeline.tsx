"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { useInView } from "framer-motion";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { RELEASES, releaseUrl, shortDate } from "./about-data";

const LAST = RELEASES.length - 1;
/** Tags were sometimes typed "v.0.11.0"; the page shows them the usual way and links the real tag. */
const label = (tag: string) => tag.replace(/^v\./, "v");

/**
 * What has shipped, as a dark timeline of real releases. When it scrolls into view the releases
 * light up once, oldest to newest, and the newest stays lit; hovering, focusing or clicking a
 * release shows what it shipped in the panel underneath, which keeps one height for all of them.
 */
export function AboutTimeline() {
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const [on, setOn] = useState(LAST);
  const [step, setLit] = useState(-1);
  // With reduced motion every release is lit from the start.
  const lit = calm ? LAST : step;
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!seen || calm || held) return;
    if (lit >= LAST) return;
    const t = window.setTimeout(() => {
      setLit(lit + 1);
      setOn(lit + 1);
    }, lit < 0 ? 200 : 420);
    return () => window.clearTimeout(t);
  }, [seen, calm, held, lit]);

  const pick = (i: number) => {
    setHeld(true);
    setLit(LAST);
    setOn(i);
  };

  return (
    <section className="relative bg-[#090909] px-5 py-14 text-[#eceae3] md:px-10 md:py-20" aria-labelledby="about-shipped">
      <DarkField edges="top" />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="about-shipped" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Dozens of releases since October.
            <span className="mt-1 block text-[#eceae3]/40">Here are six of them.</span>
          </h2>
          <div className="lg:pb-2">
            <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80">A new version ships most days. Every one is on GitHub with the changes that went into it.</p>
            <Link href="/changelog" className="mt-5 inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#eceae3]">
              Read the changelog <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
        </div>

        {/* The line of releases: a rail across the top, one box per release hanging from it. */}
        <div className="relative mt-10">
          <span aria-hidden="true" className="absolute inset-x-0 top-[5px] hidden h-[2px] bg-[#eceae3]/25 md:block" />
          <ol ref={ref} className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6 md:gap-4">
            {RELEASES.map((r, i) => {
              const live = i <= lit;
              const active = on === i && live;
              return (
                <li key={r.tag} className="relative md:pt-6">
                  <span aria-hidden="true" className={`absolute left-4 top-0 hidden size-3 transition-colors duration-300 md:block ${live ? "bg-[#f4d44d]" : "bg-[#eceae3]/30"}`} />
                  <button
                    type="button"
                    onClick={() => pick(i)}
                    onMouseEnter={() => pick(i)}
                    onFocus={() => pick(i)}
                    aria-pressed={active}
                    className={`flex h-full w-full flex-col border-2 p-4 text-left transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] md:min-h-32 ${
                      active ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : live ? "border-[#eceae3]/50 hover:border-[#eceae3]" : "border-[#eceae3]/20 text-[#eceae3]/45"
                    }`}
                  >
                    <span className={`font-mono text-[12px] ${active ? "text-black/60" : "text-[#eceae3]/55"}`}>{shortDate(r.date)}</span>
                    <span className="mt-2 font-pixel text-[clamp(1.4rem,1.8vw,1.75rem)] leading-[0.95] tracking-[-0.05em]">{r.name}</span>
                    <span className={`mt-auto pt-3 font-mono text-[12px] ${active ? "text-black/60" : "text-[#eceae3]/55"}`}>{label(r.tag)}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {/* Every release's notes sit in the same cell, only the picked one shown, so nothing below jumps. */}
        <div className="mt-10 grid border-t-2 border-[#eceae3]/15 pt-6" aria-live="polite">
          {RELEASES.map((r, i) => (
            <div key={r.tag} aria-hidden={i !== on} className={`[grid-area:1/1] grid gap-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12 ${i === on ? "" : "invisible"}`}>
              <div>
                <p className="font-mono text-[13px] tracking-[0.08em] text-[#f4d44d]">{label(r.tag)} · {shortDate(r.date)}, 2026</p>
                <p className="mt-2 text-2xl leading-tight">{r.name}</p>
              </div>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <ul className="space-y-2">
                  {r.items.map((t) => (
                    <li key={t} className="flex items-baseline gap-3 text-[17px] leading-7 text-[#eceae3]/85">
                      <span aria-hidden="true" className="size-2 shrink-0 translate-y-[-2px] bg-[#eceae3]/60" />
                      {t}
                    </li>
                  ))}
                </ul>
                <a href={releaseUrl(r.tag)} rel="noopener" tabIndex={i === on ? 0 : -1} className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 text-[#eceae3]/70 hover:text-[#f4d44d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] ${LABEL}`}>
                  {label(r.tag)} on GitHub <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
