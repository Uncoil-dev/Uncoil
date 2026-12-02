"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { CASES, caseById, type Case } from "@/components/marketing/home/cases";
import { totalCost, usd } from "@/components/marketing/home/run-data";
import { BODY, H2, LABEL } from "@/components/marketing/home/ui";

// The dashboard's real trace view, drawing the homepage's example runs.
const TraceWindow = dynamic(() => import("@/components/marketing/home/product-view").then((m) => m.TraceWindow));

const WRAP = "mx-auto w-full max-w-[1360px] px-5 md:px-10";
const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";
const PRO = plans.find((p) => p.id === "pro")!;

function Eyebrow({ children }: { children: string }) {
  return (
    <p className={`flex items-center gap-3 ${LABEL}`}>
      <span className="size-2 bg-[#f4d44d]" aria-hidden="true" />
      {children}
    </p>
  );
}

function DemoLink() {
  return (
    <a href={appHref("/demo/project")} className={`group inline-flex min-h-11 items-center gap-2 border-b-2 border-current hover:text-[#f4d44d] ${LABEL} ${ring}`}>
      Open the full live demo <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </a>
  );
}

/** Four failures as tabs; the picked one opens in the real trace view on the step that caused it. */
function CasePicker({ c, onPick }: { c: Case; onPick: (id: Case["id"]) => void }) {
  return (
    <div role="tablist" aria-label="Pick a failure" className="flex flex-wrap border-l-2 border-t-2 border-[#eceae3]">
      {CASES.map((k) => (
        <button key={k.id} type="button" role="tab" aria-selected={k.id === c.id} onClick={() => onPick(k.id)} className={`min-h-12 border-b-2 border-r-2 border-[#eceae3] px-5 transition-colors ${k.id === c.id ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${LABEL} ${ring}`}>
          {k.short}
        </button>
      ))}
    </div>
  );
}

// ── 1 · Pick a bug ─────────────────────────────────────────────────────────────────────────

function PickABug() {
  const [id, setId] = useState<Case["id"]>("empty");
  const c = caseById(id);
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="see-it">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <Eyebrow>See it work</Eyebrow>
            <h2 id="see-it" className={`mt-6 ${H2}`}>Pick a bug. See where it broke.</h2>
          </div>
          <p className={`max-w-sm text-[#eceae3]/70 ${BODY}`}>This is the real trace view with an example run. Click any step to read what went in and out.</p>
        </div>
        <div className="mt-10"><CasePicker c={c} onPick={setId} /></div>
        <div className="border-2 border-t-0 border-[#eceae3]"><TraceWindow key={c.id} c={c} /></div>
        <div className="flex flex-col gap-4 border-2 border-t-0 border-[#eceae3] px-5 py-4 md:flex-row md:items-center md:justify-between">
          <p className={`max-w-3xl text-[#eceae3]/85 ${BODY}`}>{c.shows}</p>
          <DemoLink />
        </div>
      </div>
    </section>
  );
}

// ── 2 · Pays for itself ────────────────────────────────────────────────────────────────────

const RUNS = 1000;

function PaysForItself() {
  const c = caseById("loop");
  const before = totalCost(c.run);
  const after = totalCost(c.fix.after);
  const saved = (before - after) * RUNS;
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="pays">
      <div className={`${WRAP} grid gap-10 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-stretch`}>
        <div className="min-w-0">
          <Eyebrow>See it work</Eyebrow>
          <h2 id="pays" className={`mt-6 ${H2}`}>One bug found pays for a year.</h2>
          <div className="mt-10 border-2 border-[#eceae3]"><TraceWindow c={c} /></div>
          <p className={`mt-4 text-[#eceae3]/60 ${LABEL}`}>Example run in the real trace view · click any step</p>
        </div>
        <div className="flex flex-col border-2 border-[#eceae3] p-6 md:p-8 lg:mt-[calc(theme(spacing.6)+1rem)]">
          <p className={LABEL}>This one fix</p>
          <p className="mt-6 font-pixel text-[clamp(3.5rem,5vw,4.75rem)] leading-[0.85] tracking-[-0.07em]">
            {usd(before)} <span className="text-[#eceae3]/40">→</span> {usd(after)}
          </p>
          <p className="mt-3 text-[15px] text-[#eceae3]/70">a run, after the retry loop was cut ({c.fix.why})</p>
          <div className="my-8 h-0.5 bg-[#eceae3]" />
          <p className={LABEL}>At {RUNS.toLocaleString("en-US")} runs a month</p>
          <p className="mt-4 font-pixel text-[clamp(4.5rem,7vw,6.5rem)] leading-[0.8] tracking-[-0.08em] text-[#f4d44d]">${Math.round(saved)}</p>
          <p className="mt-3 text-[15px] text-[#eceae3]/70">saved every month. Pro is ${PRO.monthly}.</p>
          <div className="mt-auto pt-8"><DemoLink /></div>
        </div>
      </div>
    </section>
  );
}

// ── 3 · Three things to try ────────────────────────────────────────────────────────────────

const TRY = [
  ["The red step", "The step that broke is marked, with its error, before you open anything."],
  ["Click a step", "Read exactly what went into the model or tool and what came back."],
  ["Cost per step", "Every step carries its tokens, cost and time, so a costly loop stands out."],
] as const;

function ThreeThings() {
  const [id, setId] = useState<Case["id"]>("loop");
  const c = caseById(id);
  return (
    <section className="bg-[#eceae3] py-16 text-[#090909] md:py-24" aria-labelledby="try-it">
      <div className={WRAP}>
        <Eyebrow>Try it before you pay</Eyebrow>
        <h2 id="try-it" className={`mt-6 max-w-4xl ${H2}`}>Click around a real failing run.</h2>
        <ol className="mt-10 grid border-l-2 border-t-2 border-[#090909] md:grid-cols-3">
          {TRY.map(([title, body], i) => (
            <li key={title} className="flex gap-5 border-b-2 border-r-2 border-[#090909] p-6">
              <span className="flex size-10 shrink-0 items-center justify-center bg-[#090909] font-pixel text-[1.5rem] text-[#f4d44d]">{i + 1}</span>
              <span>
                <span className="block font-pixel text-[1.75rem] leading-none tracking-[-0.05em]">{title}</span>
                <span className="mt-2 block text-[15px] leading-6 opacity-75">{body}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-10 bg-[#090909] text-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
          <div className="p-3"><CasePicker c={c} onPick={setId} /></div>
          <TraceWindow key={c.id} c={c} />
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <p className={`max-w-2xl opacity-80 ${BODY}`}>{c.shows}</p>
          <Link href={appHref("/sign-up")} className={`group inline-flex min-h-11 items-center gap-2 border-b-2 border-current ${LABEL} ${ring}`}>
            Do this on your own agent, free <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

// ── 4 · The live demo, in the page ─────────────────────────────────────────────────────────

const DEMO_TABS = [
  ["Traces", "/demo/project/tracing"],
  ["Costs", "/demo/project/costs"],
  ["Overview", "/demo/project"],
] as const;

/** The real dashboard on the sample project, framed in a browser window the visitor can click around. */
function LiveDemo() {
  const [tab, setTab] = useState(0);
  const src = appHref(DEMO_TABS[tab][1]);
  return (
    <section className="bg-[#090909] py-16 text-[#eceae3] md:py-24" aria-labelledby="live-demo">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <div className="max-w-3xl">
            <Eyebrow>See it work</Eyebrow>
            <h2 id="live-demo" className={`mt-6 ${H2}`}>Click around the real thing.</h2>
          </div>
          <p className={`max-w-sm text-[#eceae3]/70 ${BODY}`}>This is the actual dashboard on a sample support agent. Nothing to sign up for.</p>
        </div>
        <div className="mt-10 border-2 border-[#eceae3] shadow-[10px_10px_0_0_#f4d44d]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#eceae3] px-3 py-2">
            <div role="tablist" aria-label="Demo page" className="flex">
              {DEMO_TABS.map(([name], i) => (
                <button key={name} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)} className={`min-h-10 px-4 ${i === tab ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"} ${LABEL} ${ring}`}>
                  {name}
                </button>
              ))}
            </div>
            <a href={src} className={`inline-flex min-h-10 items-center gap-2 px-2 hover:text-[#f4d44d] ${LABEL} ${ring}`}>
              Open full screen <ArrowRight className="size-3.5" aria-hidden="true" />
            </a>
          </div>
          <iframe key={src} src={src} title="Uncoil live demo dashboard" loading="lazy" className="block h-[640px] w-full bg-[#090909] md:h-[760px]" />
        </div>
      </div>
    </section>
  );
}

const PROOFS = [PickABug, PaysForItself, ThreeThings, LiveDemo];

/** Candidates for the pricing page's "see it work" section, chosen with `n` from 1 to 4. */
export function PricingProof({ n }: { n: number }) {
  const Proof = PROOFS[n - 1] ?? PickABug;
  return <Proof />;
}
