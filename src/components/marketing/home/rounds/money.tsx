"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCalm } from "../use-calm";

/** One example run, priced call by call. */
const RUN = [
  ["llm.chat", "plan the reply", 0.0031],
  ["search_docs", "refund window", 0.0004],
  ["llm.chat", "write the answer", 0.0029],
  ["send_reply", "email", 0.0001],
] as const;

/** Spend per agent over the last 30 days, from the demo project. */
const AGENTS = [
  ["support-agent", 45.97, "7K runs · $0.0066 each"],
  ["refund-agent", 20.55, "1.5K runs · $0.0136 each"],
  ["order-status", 11.19, "1.9K runs · $0.0058 each"],
  ["onboarding-helper", 1.26, "1.6K runs · $0.0008 each"],
] as const;

/** A run that keeps asking the same tool the same thing, until the guard ends it. */
const LOOP = [
  ["01", "llm.chat", "plan the reply"],
  ["02", "search_docs", '"refund window" · 0 results'],
  ["03", "llm.chat", "try again"],
  ["04", "search_docs", '"refund window" · 0 results'],
  ["05", "llm.chat", "try again"],
  ["06", "search_docs", '"refund window" · 0 results'],
] as const;

const total = RUN.reduce((s, r) => s + r[2], 0);
const top = AGENTS[0][1];

const VIEWS: readonly ReactNode[] = [
  <div key="run" className="font-mono text-[14px] md:text-[16px]">
    <p className="flex justify-between border-b-2 border-[#090909] pb-3 font-sans text-[15px] font-medium">
      <span>support-agent · run_9f3a</span>
      <span className="font-mono">4 steps</span>
    </p>
    {RUN.map(([name, note, cost]) => (
      <p key={note} className="grid grid-cols-[1fr_auto] items-center gap-x-4 border-b border-black/10 py-2.5">
        <span>
          {name} <span className="text-black/45">· {note}</span>
        </span>
        <span>${cost.toFixed(4)}</span>
        <span aria-hidden="true" className="col-span-2 mt-1.5 block h-1.5 bg-[#090909]" style={{ width: `${(cost / 0.0031) * 100}%` }} />
      </p>
    ))}
    <p className="mt-4 flex items-end justify-between">
      <span className="text-black/55">this run</span>
      <span className="font-pixel text-5xl leading-none tracking-[-0.06em] md:text-6xl">${total.toFixed(4)}</span>
    </p>
  </div>,
  <div key="agents" className="font-mono text-[14px] md:text-[16px]">
    <p className="flex justify-between border-b-2 border-[#090909] pb-3 font-sans text-[15px] font-medium">
      <span>By agent · last 30 days</span>
      <span className="font-mono">$78.97</span>
    </p>
    {AGENTS.map(([name, cost, note], i) => (
      <div key={name} className="border-b border-black/10 py-3">
        <p className="flex justify-between">
          <span>{name}</span>
          <span>${cost.toFixed(2)}</span>
        </p>
        <span aria-hidden="true" className={`mt-2 block h-2.5 ${i === 0 ? "bg-[#f4d44d] outline outline-2 outline-[#090909]" : "bg-[#090909]"}`} style={{ width: `${(cost / top) * 100}%` }} />
        <p className="mt-1.5 text-[12px] text-black/50">{note}</p>
      </div>
    ))}
  </div>,
  <div key="guard" className="font-mono text-[14px] md:text-[15px]">
    <p className="flex justify-between border-b-2 border-[#090909] pb-3 font-sans text-[15px] font-medium">
      <span>support-agent · guard &quot;safe&quot;</span>
      <span className="font-mono">$0.0102</span>
    </p>
    {LOOP.map(([n, name, note]) => (
      <p key={n} className={`grid grid-cols-[2rem_7.5rem_1fr] gap-x-3 border-b border-black/10 py-2 ${name === "search_docs" ? "" : "text-black/50"}`}>
        <span className="text-black/40">{n}</span>
        <span>{name}</span>
        <span className="truncate text-black/55">{note}</span>
      </p>
    ))}
    <p className="mt-3 border-l-4 border-[#f4d44d] bg-[#090909] px-4 py-3 text-[#eceae3]">
      07 refused · search_docs ran 3 times in a row with the same result
    </p>
  </div>,
];

const QUESTIONS = [
  { tag: "Per run", q: "What did this run cost?", a: "Every model call is priced as it happens and added to its run, so a run's cost sits next to its steps." },
  { tag: "Per agent", q: "Which agent eats the bill?", a: "Split spend by agent, model or day, with what one run costs in each." },
  { tag: "Spend guard", q: "Can it stop a run that loops?", a: "One option turns on the guard: a run that passes its cap or repeats itself ends before it spends more." },
] as const;

/** Drafting dots on the dark block behind the window, fading toward the left. */
const DOTS = {
  backgroundImage: "radial-gradient(rgba(236,234,227,0.28) 1.2px, transparent 1.4px)",
  backgroundSize: "12px 12px",
  maskImage: "linear-gradient(90deg, transparent 0%, black 55%)",
} as const;

/**
 * Money. A light section with the three questions a buyer asks about cost on the left, each with
 * a small ink tag; the open one is full strength, the others dim. On the right a dark block with
 * a dot field holds one cream window that shows the answer, large and readable: one run's cost
 * line by line, spend by agent, or the guard ending a looping run. The questions step on by
 * themselves; clicking or hovering one holds it.
 */
export function Money() {
  const calm = useCalm();
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (calm || held) return;
    const t = setInterval(() => setOn((i) => (i + 1) % QUESTIONS.length), 4200);
    return () => clearInterval(t);
  }, [calm, held]);

  return (
    <section id="money" className="scroll-mt-16 px-5 py-24 text-[#090909] md:px-10 md:py-32" aria-labelledby="money-title">
      <div className="mx-auto w-full max-w-[1280px]">
        <h2 id="money-title" className="max-w-[18ch] font-pixel text-[clamp(2.75rem,5.6vw,5.75rem)] leading-[0.9] tracking-[-0.07em] text-balance">
          Know what it costs.
          <span className="mt-2 block text-black/40">Stop what loops.</span>
        </h2>

        <div className="mt-14 grid gap-10 md:mt-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14" onMouseLeave={() => setHeld(false)}>
          <ul className="grid content-start gap-2">
            {QUESTIONS.map((x, i) => (
              <li key={x.tag}>
                <button
                  type="button"
                  onClick={() => {
                    setOn(i);
                    setHeld(true);
                  }}
                  onMouseEnter={() => {
                    setOn(i);
                    setHeld(true);
                  }}
                  aria-pressed={on === i}
                  className={`w-full border-r-2 py-5 pr-6 text-left transition-[opacity,border-color] duration-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909] ${on === i ? "border-[#090909]" : "border-black/15 opacity-45 hover:opacity-75"}`}
                >
                  <span className={`inline-block px-2 py-1 font-mono text-[11px] uppercase tracking-[0.14em] ${on === i ? "bg-[#090909] text-[#f4d44d]" : "bg-black/10"}`}>{x.tag}</span>
                  <span className="mt-3 block text-[clamp(1.4rem,2.2vw,1.9rem)] leading-tight">{x.q}</span>
                  <span className="mt-2 block max-w-[42ch] text-[16px] leading-7 text-black/70">{x.a}</span>
                </button>
              </li>
            ))}
            <li className="flex flex-wrap gap-x-6 pt-4">
              <Link href="/demo/project" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                Open the demo <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
              <Link href="/docs/spend-guard" className="inline-flex min-h-11 items-center gap-2 text-[15px] underline underline-offset-4 hover:text-black/60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#090909]">
                How the guard works <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </li>
          </ul>

          <div className="relative flex items-center justify-center bg-[#090909] px-5 py-12 md:px-14 md:py-16">
            <span aria-hidden="true" className="absolute inset-0" style={DOTS} />
            <div aria-live="polite" className="relative w-full max-w-[34rem] border-2 border-[#090909] bg-[#f7f6f1] p-6 shadow-[10px_10px_0_0_#f4d44d] md:p-8">
              {VIEWS[on]}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
