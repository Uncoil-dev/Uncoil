"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "framer-motion";
import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { LABEL } from "@/components/marketing/home/ui";
import { useCalm } from "@/components/marketing/home/use-calm";
import { formatUsd } from "@/lib/health-report";
import { headlineFigures, SAMPLE_REPORT, STAGES } from "./data";

const savings = SAMPLE_REPORT.findings.reduce((sum, f) => sum + (f.monthlyUsd ?? 0), 0);

/**
 * How does it work? A full-width dark diagram of the four stages, bracketed by who acts: you pay
 * and upload, Uncoil adds it up, you read. The stages light one after another once, when the
 * diagram scrolls into view, and stay lit; the last one holds the cream fill. Under it, what the
 * sample week came out as.
 */
export function ReportSteps() {
  const calm = useCalm();
  const ref = useRef<HTMLOListElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const [lit, setLit] = useState(-1);
  const at = calm ? STAGES.length - 1 : lit;

  useEffect(() => {
    if (!seen || calm) return;
    const timers = STAGES.map((_, i) => setTimeout(() => setLit(i), 250 + i * 700));
    return () => timers.forEach(clearTimeout);
  }, [seen, calm]);

  const figures = Object.fromEntries(headlineFigures(SAMPLE_REPORT));

  return (
    <section className="relative bg-[#090909] px-5 py-12 text-[#eceae3] md:px-10 md:py-16" aria-labelledby="hr-how">
      <DarkField />
      <div className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="hr-how" className="font-pixel text-[clamp(2.6rem,5.8vw,5.75rem)] normal-case leading-[0.9] tracking-[-0.07em]">Pay, upload, read.</h2>
          <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/75 lg:pb-2">No account and nothing to install. You hand over a file, and the report opens a few seconds later.</p>
        </div>

        <div className="mt-12">
          <div aria-hidden="true" className="mb-3 hidden grid-cols-4 gap-10 font-mono text-[12px] uppercase tracking-[0.14em] md:grid">
            <span className="col-span-2 border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">You</span>
            <span className="border-x-2 border-t-2 border-[#f4d44d] px-3 pt-2 text-[#f4d44d]">Uncoil</span>
            <span className="border-x-2 border-t-2 border-[#eceae3]/30 px-3 pt-2 text-[#eceae3]/60">You</span>
          </div>
          <ol ref={ref} className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-10">
            {STAGES.map((s, i) => {
              const on = i <= at;
              const head = i === at;
              return (
                <li
                  key={s.name}
                  className={`relative flex min-h-40 flex-col border-2 p-4 transition-colors duration-500 md:min-h-44 md:p-5 ${head ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : on ? "border-[#eceae3]" : "border-[#eceae3]/25 text-[#eceae3]/50"}`}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-pixel text-[clamp(1.4rem,2vw,1.9rem)] leading-[0.95] tracking-[-0.05em]">{s.name}</span>
                    <span aria-hidden="true" className={`mt-1 size-2.5 shrink-0 transition-colors duration-500 ${head ? "bg-[#f4d44d] outline outline-2 outline-[#090909]" : on ? "bg-[#f4d44d]" : "bg-[#eceae3]/25"}`} />
                  </span>
                  <span className={`mt-auto pt-5 font-mono text-[12px] leading-5 ${head ? "text-black/65" : "text-[#eceae3]/60"}`}>
                    {s.tags.map((t) => <span key={t} className="block">{t}</span>)}
                  </span>
                  {i < STAGES.length - 1 && (
                    <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -right-10 top-1/2 hidden w-10 -translate-y-1/2 md:block">
                      <path d="M2 6 H34 M28 1 L35 6 L28 11" fill="none" stroke="#eceae3" strokeOpacity={i < at ? 0.9 : 0.3} strokeWidth="1.5" />
                    </svg>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        {/* What the sample week came out as, in the report's own numbers. */}
        <dl className="mt-10 grid grid-cols-2 gap-y-6 border-t-2 border-[#eceae3]/15 pt-6 md:grid-cols-4">
          <div><dt className={`text-[#eceae3]/55 ${LABEL}`}>Sample week in</dt><dd className="mt-2 font-pixel text-3xl tracking-[-0.06em]">{SAMPLE_REPORT.totals.spans.toLocaleString("en-US")} steps</dd></div>
          <div><dt className={`text-[#eceae3]/55 ${LABEL}`}>Spend found</dt><dd className="mt-2 font-pixel text-3xl tracking-[-0.06em]">{figures.Spend}</dd></div>
          <div><dt className={`text-[#eceae3]/55 ${LABEL}`}>Fixes ranked</dt><dd className="mt-2 font-pixel text-3xl tracking-[-0.06em]">{SAMPLE_REPORT.findings.length}</dd></div>
          <div><dt className={`text-[#eceae3]/55 ${LABEL}`}>Could save</dt><dd className="mt-2 font-pixel text-3xl tracking-[-0.06em]">{formatUsd(savings)}/mo</dd></div>
        </dl>
      </div>
    </section>
  );
}
