"use client";

import { DarkField } from "@/components/marketing/home/rounds/dark-field";
import { hops, SpanPath, useSpanWalk } from "@/components/marketing/company/span-path";
import { dataLocations } from "@/lib/data-locations";

const BADGE = { yes: "EU", own: "Our server", no: "Outside EU" } as const;

/**
 * Where your data goes, as one full-width dark diagram: a span walks the four hops once, then the
 * picked hop is told in words on the left while the ledger on the right names every place data
 * sits and frames the rows that hop writes to.
 */
export function DataPath({ side }: { side: string }) {
  const { ref, on, reached, pick, moving } = useSpanWalk();
  const hop = hops[on];
  return (
    <section id="data" className="relative scroll-mt-16 bg-[#090909] px-5 py-12 text-[#eceae3] md:px-10 md:py-14" aria-labelledby="data-title">
      <DarkField />
      <div ref={ref} className="relative mx-auto w-full max-w-[1280px]">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
          <h2 id="data-title" className="font-pixel text-[clamp(2.4rem,4.2vw,4.25rem)] leading-[0.9] tracking-[-0.07em] text-balance">
            Follow one span.
            <span className="mt-1 block text-[#eceae3]/40">Every place it sits, named.</span>
          </h2>
          <p className="max-w-[40ch] text-lg leading-8 text-[#eceae3]/80 lg:pb-2">{side}</p>
        </div>

        <div className="mt-8">
          <SpanPath on={on} reached={reached} onPick={pick} moving={moving} />
        </div>

        <div className="mt-8 grid gap-8 border-t-2 border-[#eceae3]/15 pt-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12">
          {/* Every hop's words sit in the same cell, only the shown one visible, so nothing below jumps. */}
          <div className="grid" aria-live="polite">
            {hops.map((h, i) => (
              <div key={h.name} aria-hidden={i !== on} className={`[grid-area:1/1] ${i === on ? "" : "invisible"}`}>
                <p className="font-mono text-[13px] uppercase tracking-[0.12em] text-[#f4d44d]">
                  Hop {i + 1} · {h.where}
                </p>
                <p className="mt-2 text-2xl leading-tight">{h.name}</p>
                <p className="mt-3 max-w-[38ch] text-[16px] leading-7 text-[#eceae3]/70">{h.body}</p>
                <p className="mt-4 font-mono text-[12px] text-[#eceae3]/50">{h.stores.length ? `Writes to ${h.stores.length} ${h.stores.length === 1 ? "place" : "places"} in the list.` : "Nothing is stored at this hop."}</p>
              </div>
            ))}
          </div>

          <ul className="grid gap-px self-start border-2 border-[#eceae3]/20 bg-[#eceae3]/10 sm:grid-cols-2" aria-label="Every place your data sits">
            {dataLocations.map((row) => {
              const hit = (hop.stores as readonly string[]).includes(row.what);
              return (
                <li key={row.what} className={`relative bg-[#090909] px-4 py-3 transition-colors duration-300 ${hit ? "text-[#eceae3]" : "text-[#eceae3]/55"}`}>
                  {hit && <span aria-hidden="true" className="pointer-events-none absolute -inset-px border-2 border-[#f4d44d]" />}
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-[15px] font-medium leading-6">{row.what}</span>
                    <span className={`mt-0.5 shrink-0 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${row.eu === "no" ? "border border-current" : "bg-[#eceae3]/10"}`}>{BADGE[row.eu]}</span>
                  </span>
                  <span className="mt-1 block font-mono text-[11px] leading-5 opacity-80">{row.where} · {row.place}</span>
                  <span className="mt-1 block text-[13px] leading-5 opacity-70">{row.note}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
