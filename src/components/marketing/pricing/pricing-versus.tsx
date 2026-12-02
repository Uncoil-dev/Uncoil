"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useInView } from "framer-motion";


import { allBills, defaultBill, spansFor, VENDOR_PRICES_AS_OF, type BillInput, type BillRow } from "@/lib/tools/observability-bill";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#090909]";

/** Three common sizes of agent traffic; every bill is worked out from the same numbers. */
export const SIZES = [
  { name: "Side project", runs: 2_000, members: 1 },
  { name: "Small team", runs: 20_000, members: 3 },
  { name: "Growing", runs: 60_000, members: 8 },
] as const;

const input = (runs: number, members: number): BillInput => ({ ...defaultBill, runsPerMonth: runs, members });

/** "$19", "$117+" when only the least is known, "Ask" when there is no list price. */
export function billLabel(row: BillRow) {
  if (row.amount === null) return "Ask";
  const n = Number.isInteger(row.amount) ? row.amount : Math.round(row.amount);
  return `$${n.toLocaleString("en-US")}${row.kind === "from" ? "+" : ""}`;
}

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#090909]" aria-hidden="true" />
      {children}
    </p>
  );
}

function SizePicker({ at, onPick }: { at: number; onPick: (i: number) => void }) {
  return (
    <div role="radiogroup" aria-label="How big is your agent traffic" className="flex flex-wrap border-l-2 border-t-2 border-[#090909]">
      {SIZES.map((s, i) => (
        <button key={s.name} type="button" role="radio" aria-checked={i === at} onClick={() => onPick(i)} className={`min-h-12 border-b-2 border-r-2 border-[#090909] px-5 text-left transition-colors ${i === at ? "bg-[#090909] text-[#eceae3]" : "hover:bg-[#090909]/10"} ${ring}`}>
          <span className={`block ${LABEL}`}>{s.name}</span>
          <span className="block text-[13px] opacity-70">{s.runs.toLocaleString("en-US")} runs · {s.members} {s.members === 1 ? "person" : "people"}</span>
        </button>
      ))}
    </div>
  );
}

function Fine({ spans }: { spans: number }) {
  return (
    <p className="mt-6 max-w-4xl text-[13px] leading-5 opacity-60">
      Each run is 1 agent step, 5 model calls and 3 tool calls ({spans.toLocaleString("en-US")} spans a month on Uncoil). Other tools&apos; prices are from their public pricing pages on {VENDOR_PRICES_AS_OF}. A &quot;+&quot; means they charge more above that, at a rate their page does not show.{" "}
      <Link href="/tools/ai-observability-cost-calculator" className="underline underline-offset-2 hover:opacity-100">Try your own numbers</Link>
    </p>
  );
}

function Head({ id, title, line }: { id: string; title: string; line: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-8">
      <div className="max-w-3xl">
        <Eyebrow>Versus the others</Eyebrow>
        <h2 id={id} className={`mt-6 ${H2}`}>{title}</h2>
      </div>
      <p className={`max-w-sm opacity-75 ${BODY}`}>{line}</p>
    </div>
  );
}

function Bars() {
  const [at, setAt] = useState(1);
  const s = SIZES[at];
  const bills = allBills(input(s.runs, s.members));
  const top = Math.max(...bills.map((b) => b.amount ?? 0), 1);
  const list = useRef<HTMLUListElement>(null);
  const seen = useInView(list, { once: true, amount: 0.4 });
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="vs-bars">
      <div className={WRAP}>
        <Head id="vs-bars" title="What the same traffic costs elsewhere." line="Flat price on Uncoil. No per-seat charge, no bill for going over." />
        <div className="mt-10"><SizePicker at={at} onPick={setAt} /></div>
        <ul ref={list} className="mt-10 grid gap-5">
          {bills.map((b, i) => {
            const us = b.tool === "Uncoil";
            const w = `${Math.max(2, ((b.amount ?? 0) / top) * 100)}%`;
            return (
              <li key={b.tool} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 md:grid-cols-[160px_minmax(0,1fr)_120px]">
                <p className={us ? "font-pixel text-[2rem] leading-none tracking-[-0.05em]" : `${LABEL}`}>{b.tool} <span className="block font-mono text-[10px] uppercase tracking-[0.16em] opacity-60">{b.plan}</span></p>
                <div className="col-span-2 h-12 border-2 border-[#090909] max-md:order-last md:col-span-1">
                  <div className={`h-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${us ? "bg-[#f4d44d]" : b.kind === "from" ? "bg-[repeating-linear-gradient(90deg,#090909_0_12px,transparent_12px_16px)]" : "bg-[#090909]"}`} style={{ width: seen ? w : "0%", transitionDelay: seen ? `${i * 140}ms` : "0ms" }} />
                </div>
                <p className={`text-right font-pixel leading-none tracking-[-0.06em] ${us ? "text-[3rem]" : "text-[2.25rem]"}`}>{billLabel(b)}</p>
              </li>
            );
          })}
        </ul>
        <Fine spans={spansFor(input(s.runs, s.members))} />
      </div>
    </section>
  );
}

/** The pricing page's comparison with other tools, worked out from the same traffic. */
export function PricingVersus() {
  return <Bars />;
}
