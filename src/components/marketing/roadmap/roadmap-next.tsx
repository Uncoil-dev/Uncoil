"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LABEL } from "@/components/marketing/home/ui";

/** What each item in progress already gives you today, from the product's own data. Built on the server. */
export type NextItem = { name: string; today: string; href: string; link: string } & (
  | { kind: "chips"; chips: readonly string[] }
  | { kind: "before-after"; before: string; after: string }
  | { kind: "rows"; head: readonly string[]; rows: readonly (readonly string[])[] }
  | { kind: "code"; file: string; code: string }
);

/** Faint cream marks for the panel: the night panel's own texture, a row of tick rulers. */
const TICKS = {
  backgroundImage: `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='48' height='24'><g fill='%23eceae3'><rect x='0' y='0' width='1' height='8' opacity='0.12'/><rect x='12' y='0' width='1' height='4' opacity='0.08'/><rect x='24' y='0' width='1' height='4' opacity='0.08'/><rect x='36' y='0' width='1' height='4' opacity='0.08'/></g></svg>")`,
} as const;

function Corners() {
  const c = "absolute size-3 border-[#eceae3]/40";
  return (
    <span aria-hidden="true">
      <span className={`${c} left-3 top-3 border-l-2 border-t-2`} />
      <span className={`${c} right-3 top-3 border-r-2 border-t-2`} />
    </span>
  );
}

/** The card for one item: what you can use today, cut from the real thing. */
function Today({ item }: { item: NextItem }) {
  if (item.kind === "chips")
    return (
      <ul className="flex flex-wrap gap-2">
        {item.chips.map((c) => (
          <li key={c} className="border border-[#090909]/25 px-2.5 py-1 font-mono text-[12px] leading-5">{c}</li>
        ))}
      </ul>
    );
  if (item.kind === "before-after")
    return (
      <div className="grid gap-3 font-mono text-[12px] leading-5 md:text-[13px]">
        <p className="border border-[#090909]/25 p-3"><span className={`mb-1 block text-[#090909]/55 ${LABEL}`}>Your agent sends</span>{item.before}</p>
        <p className="border-2 border-[#090909] bg-[#090909] p-3 text-[#eceae3]"><span className={`mb-1 block text-[#f4d44d] ${LABEL}`}>Uncoil stores</span>{item.after}</p>
      </div>
    );
  if (item.kind === "rows")
    return (
      <table className="w-full border-collapse text-left font-mono text-[12px] leading-5 md:text-[13px]">
        <thead>
          <tr>{item.head.map((h) => <th key={h} scope="col" className={`border-b-2 border-[#090909] pb-2 pr-3 font-normal text-[#090909]/55 ${LABEL}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {item.rows.map((r) => (
            <tr key={r[0]}>{r.map((c, i) => <td key={i} className="border-b border-[#090909]/15 py-2 pr-3">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    );
  return (
    <div className="border-2 border-[#090909] bg-[#090909] text-[#eceae3]">
      <p className={`border-b border-[#eceae3]/15 px-3 py-2 text-[#eceae3]/55 ${LABEL}`}>{item.file}</p>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-5 md:text-[13px]"><code>{item.code}</code></pre>
    </div>
  );
}

/**
 * What ships soon? A big dark panel with the work in progress as notes down the left. Picking a
 * note shows, on the card hanging out of the panel, the part of it you can already use today.
 * Every card is laid out in the same cell, so the section keeps one height whichever is picked.
 */
export function RoadmapNext({ items }: { items: readonly NextItem[] }) {
  const [on, setOn] = useState(0);
  return (
    <section id="next" className="scroll-mt-16 px-5 pb-16 pt-12 md:px-10 md:pb-24 md:pt-16" aria-labelledby="next-title">
      <div className="relative mx-auto w-full max-w-[1280px] border-2 border-[#090909] bg-[#090909] px-5 pb-0 pt-10 text-[#eceae3] md:px-12 md:pt-14" style={TICKS}>
        <Corners />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
          <div className="min-w-0">
            <h2 id="next-title" className="font-pixel text-[clamp(2.3rem,4vw,3.9rem)] leading-[0.9] tracking-[-0.07em] text-balance">
              Building now<span className="text-[#f4d44d]">.</span>
              <span className="mt-1 block text-[#eceae3]/40">Most of it works today.</span>
            </h2>
            <p className="mt-5 max-w-[36ch] text-base leading-7 text-[#eceae3]/75 md:text-lg md:leading-8">
              Each item grows something you can already use. Pick one to see that part.
            </p>
            <div role="tablist" aria-label="Work in progress" className="mt-8 grid gap-2 pb-10 lg:pb-14">
              {items.map((it, i) => (
                <button
                  key={it.name}
                  type="button"
                  role="tab"
                  id={`next-tab-${i}`}
                  aria-selected={on === i}
                  aria-controls={`next-card-${i}`}
                  onClick={() => setOn(i)}
                  onMouseEnter={() => setOn(i)}
                  onFocus={() => setOn(i)}
                  className={`flex min-h-12 items-center gap-4 border-2 px-4 py-3 text-left text-[15px] leading-6 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] ${on === i ? "border-[#eceae3] bg-[#eceae3] text-[#090909]" : "border-[#eceae3]/25 text-[#eceae3]/80 hover:border-[#eceae3]/60"}`}
                >
                  <span aria-hidden="true" className={`size-2.5 shrink-0 ${on === i ? "bg-[#f4d44d] outline outline-2 outline-[#090909]" : "bg-[#eceae3]/30"}`} />
                  {it.name}
                </button>
              ))}
            </div>
          </div>
          {/* The card hangs out of the panel's bottom edge onto the paper. */}
          <div className="-mb-10 grid min-w-0 lg:-mb-16 lg:self-end">
            {items.map((it, i) => (
              <div
                key={it.name}
                role="tabpanel"
                id={`next-card-${i}`}
                aria-labelledby={`next-tab-${i}`}
                aria-hidden={on !== i}
                className={`[grid-area:1/1] flex min-w-0 flex-col border-2 border-[#090909] bg-[#eceae3] p-5 text-[#090909] shadow-[10px_10px_0_0_#f4d44d] md:p-7 ${on === i ? "" : "invisible"}`}
              >
                <p className={`text-[#090909]/55 ${LABEL}`}>Works today</p>
                <p className="mt-2 max-w-[48ch] text-[15px] leading-6">{it.today}</p>
                <div className="mt-5 flex-1">
                  <Today item={it} />
                </div>
                <Link href={it.href} tabIndex={on === i ? 0 : -1} className="mt-5 inline-flex min-h-10 items-center gap-2 self-start text-[15px] underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                  {it.link} <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
