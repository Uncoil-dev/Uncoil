"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useInView } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { allBills, defaultBill, spansFor, VENDOR_PRICES_AS_OF, type BillInput, type BillRow } from "@/lib/tools/observability-bill";
import { BODY, H2, H3, LABEL } from "@/components/marketing/home/ui";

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

// ── 1 · Four receipts ──────────────────────────────────────────────────────────────────────

function Receipts() {
  const [at, setAt] = useState(1);
  const s = SIZES[at];
  const bills = allBills(input(s.runs, s.members));
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="vs-receipts">
      <div className={WRAP}>
        <Head id="vs-receipts" title="Same agent. Four bills." line="Pick a size. Every bill below is for exactly the same traffic." />
        <div className="mt-10"><SizePicker at={at} onPick={setAt} /></div>
        <ul className="mt-8 grid border-l-2 border-t-2 border-[#090909] sm:grid-cols-2 lg:grid-cols-4">
          {bills.map((b) => {
            const us = b.tool === "Uncoil";
            return (
              <li key={b.tool} className={`flex flex-col border-b-2 border-r-2 border-[#090909] p-6 ${us ? "bg-[#090909] text-[#eceae3]" : ""}`}>
                <p className={`flex items-center justify-between ${LABEL}`}>
                  <span>{b.tool}</span>
                  <span className="opacity-60">{b.plan}</span>
                </p>
                <p className={`mt-8 font-pixel text-[clamp(3.5rem,5vw,4.75rem)] leading-[0.8] tracking-[-0.08em] ${us ? "text-[#f4d44d]" : ""}`}>{billLabel(b)}</p>
                <p className={`mt-2 opacity-60 ${LABEL}`}>a month</p>
                <p className="mt-8 text-[14px] leading-6 opacity-75">{b.note}</p>
              </li>
            );
          })}
        </ul>
        <Fine spans={spansFor(input(s.runs, s.members))} />
      </div>
    </section>
  );
}

// ── 2 · Bars ───────────────────────────────────────────────────────────────────────────────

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

// ── 3 · Slide your own ─────────────────────────────────────────────────────────────────────

const RUN_STEPS = [1_000, 2_000, 5_000, 10_000, 20_000, 40_000, 60_000];

function SlideYourOwn() {
  const [r, setR] = useState(4);
  const [members, setMembers] = useState(3);
  const runs = RUN_STEPS[r];
  const [us, ...rest] = allBills(input(runs, members));
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="vs-slide">
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]`}>
        <div>
          <Eyebrow>Versus the others</Eyebrow>
          <h2 id="vs-slide" className={`mt-6 ${H2}`}>Your traffic, their price.</h2>
          <div className="mt-10 grid gap-8">
            <label className="grid gap-3">
              <span className={`flex justify-between ${LABEL}`}><span>Runs a month</span><output>{runs.toLocaleString("en-US")}</output></span>
              <input type="range" min={0} max={RUN_STEPS.length - 1} value={r} onChange={(e) => setR(Number(e.target.value))} className="accent-[#090909]" />
            </label>
            <label className="grid gap-3">
              <span className={`flex justify-between ${LABEL}`}><span>People on the team</span><output>{members}</output></span>
              <input type="range" min={1} max={20} value={members} onChange={(e) => setMembers(Number(e.target.value))} className="accent-[#090909]" />
            </label>
          </div>
        </div>
        <div className="flex flex-col bg-[#090909] p-6 text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d] md:p-10">
          <p className={LABEL}>On Uncoil {us.plan}</p>
          <p className="mt-6 font-pixel text-[clamp(5rem,9vw,8rem)] leading-[0.8] tracking-[-0.08em] text-[#f4d44d]">{billLabel(us)}</p>
          <p className="mt-3 text-[15px] text-[#eceae3]/70">a month, whoever on the team looks.</p>
          <ul className="mt-10 border-t-2 border-[#eceae3]">
            {rest.map((b) => (
              <li key={b.tool} className="flex items-baseline justify-between gap-4 border-b border-[#eceae3]/25 py-4">
                <span className={LABEL}>{b.tool} <span className="opacity-60">· {b.plan}</span></span>
                <span className={H3}>{billLabel(b)}</span>
              </li>
            ))}
          </ul>
          <Link href={appHref("/sign-up")} className={`group mt-8 inline-flex min-h-11 w-fit items-center gap-2 border-b-2 border-current hover:text-[#f4d44d] ${LABEL}`}>
            Start free <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className={WRAP}><Fine spans={spansFor(input(runs, members))} /></div>
    </section>
  );
}

const LOOKS = [Receipts, Bars, SlideYourOwn];

/** Candidates for the pricing page's comparison with other tools, chosen with `n` from 1 to 3. */
export function PricingVersus({ n }: { n: number }) {
  const Look = LOOKS[n - 1] ?? Receipts;
  return <Look />;
}
