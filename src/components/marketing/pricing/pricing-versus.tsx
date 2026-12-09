"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useInView } from "framer-motion";


import { allBills, defaultBill, spansFor, VENDOR_PRICES_AS_OF, type BillInput, type BillRow } from "@/lib/tools/observability-bill";
import { ArrowRight } from "lucide-react";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

const WRAP = "mx-auto w-full max-w-[1280px] px-5 md:px-10";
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

function SizePicker({ at, onPick }: { at: number; onPick: (i: number) => void }) {
  return (
    <div role="radiogroup" aria-label="How big is your agent traffic" className="grid gap-2">
      {SIZES.map((s, i) => (
        <button key={s.name} type="button" role="radio" aria-checked={i === at} onClick={() => onPick(i)} className={`flex min-h-16 items-center justify-between gap-4 border-2 border-[#090909] px-5 text-left transition-colors duration-200 ${i === at ? "bg-[#090909] text-[#eceae3]" : "bg-[#eceae3] hover:bg-[#090909]/10"} ${ring}`}>
          <span>
            <span className="block font-pixel text-[1.6rem] leading-none tracking-[-0.05em]">{s.name}</span>
            <span className="mt-1 block text-[13px] opacity-70">{s.runs.toLocaleString("en-US")} runs a month · {s.members} {s.members === 1 ? "person" : "people"}</span>
          </span>
          <ArrowRight className={`size-4 shrink-0 transition-opacity ${i === at ? "opacity-100" : "opacity-0"}`} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** Bars rise from one baseline, Uncoil's in yellow; a striped top means the bill goes on past what their page shows. */
function Columns({ bills, seen }: { bills: BillRow[]; seen: boolean }) {
  const top = Math.max(...bills.map((b) => b.amount ?? 0), 1);
  return (
    <ul className="grid h-[300px] grid-cols-4 items-end gap-3 border-b-2 border-[#090909] md:h-[380px] md:gap-6">
      {bills.map((b, i) => {
        const us = b.tool === "Uncoil";
        const h = `${Math.max(4, ((b.amount ?? 0) / top) * 100)}%`;
        return (
          <li key={b.tool} className="flex h-full flex-col justify-end">
            <p className={`mb-2 font-pixel leading-none tracking-[-0.06em] transition-opacity duration-500 ${us ? "text-[clamp(2rem,3.6vw,3.25rem)]" : "text-[clamp(1.5rem,2.6vw,2.25rem)]"} ${seen ? "opacity-100" : "opacity-0"}`} style={{ transitionDelay: seen ? `${400 + i * 140}ms` : "0ms" }}>
              {billLabel(b)}
            </p>
            <div
              className={`relative transition-[height] duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${us ? "border-2 border-b-0 border-[#090909] bg-[#f4d44d]" : "bg-[#090909]"}`}
              style={{ height: seen ? h : "0%", transitionDelay: seen ? `${i * 140}ms` : "0ms" }}
            >
              {b.kind === "from" && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-7 bg-[repeating-linear-gradient(180deg,#eceae3_0_3px,transparent_3px_7px)]" />}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The comparison with other tools' bills, worked out from the same traffic: sizes on the left, bills as columns on the right. */
export function PricingVersus() {
  const [at, setAt] = useState(1);
  const s = SIZES[at];
  const bills = allBills(input(s.runs, s.members));
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.4 });
  const spans = spansFor(input(s.runs, s.members));
  return (
    <section aria-labelledby="vs-title" className="py-16 text-[#090909] md:py-20">
      <div className={WRAP}>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
          <div className="grid content-start gap-8">
            <h2 id="vs-title" className={H2}>The same traffic, elsewhere.</h2>
            <p className={`max-w-md opacity-75 ${BODY}`}>Flat price on Uncoil, with members included. No bill for going over.</p>
            <SizePicker at={at} onPick={setAt} />
          </div>
          <div ref={ref}>
            <Columns bills={bills} seen={seen} />
            <ul className="mt-3 grid grid-cols-4 gap-3 md:gap-6">
              {bills.map((b) => (
                <li key={b.tool}>
                  <p className={b.tool === "Uncoil" ? "font-pixel text-[1.4rem] leading-none tracking-[-0.05em]" : "text-[14px] font-medium"}>{b.tool}</p>
                  <p className={`mt-1 opacity-60 ${LABEL}`}>{b.plan}</p>
                </li>
              ))}
            </ul>
            <p className="mt-8 text-[13px] leading-5 opacity-60">
              Each run is 1 agent step, 5 model calls and 3 tool calls ({spans.toLocaleString("en-US")} spans a month on Uncoil). Other tools&apos; prices are from their public pricing pages on {VENDOR_PRICES_AS_OF}. A striped top means they charge more above that, at a rate their page does not show.{" "}
              <Link href="/tools/ai-observability-cost-calculator" className="underline underline-offset-2 hover:opacity-100">Try your own numbers</Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
