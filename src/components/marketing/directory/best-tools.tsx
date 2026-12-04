"use client";

import Link from "next/link";
import { useState } from "react";
import type { Comparison } from "@/lib/seo-pages";
import { BODY, H2, H3, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";

const ring = "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]";

export type Criterion = { name: string; look: string; ask: string; uncoil: string };

/** The five questions that decide it, each with what to look for, a question for any vendor and how Uncoil answers it. */
export const criteria: readonly Criterion[] = [
  { name: "How traces get in", look: "OpenTelemetry support, so your instrumentation is not locked to one vendor.", ask: "Can I send standard OTLP spans, or only through your SDK?", uncoil: "Accepts spans over OTLP HTTP. The TypeScript and Python SDKs are optional." },
  { name: "Whole runs", look: "An agent makes many model and tool calls per task. You want them in one trace, in order.", ask: "Can I open one run and see every model and tool call nested in order?", uncoil: "One run is one trace, with its model and tool calls nested in order." },
  { name: "Cost you can act on", look: "Cost per run and per task matters more than the monthly total.", ask: "Can I see cost, tokens and latency for a single run, and get alerted on them?", uncoil: "Cost, tokens and latency per run, with alerts." },
  { name: "Evaluation and alerts", look: "Tracing tells you what happened. Evaluation and alerts tell you what to fix first.", ask: "Can a failed run become a test case without leaving the product?", uncoil: "Evaluation datasets, scores and release gates sit in the same product." },
  { name: "Where data lives", look: "Hosting options, such as an EU region or self-hosting, before you commit.", ask: "Which regions can you host in, and can I run it myself?", uncoil: "Managed cloud with an EU region. Not self-hostable." },
];

/** Left: the five questions as a picker. Right: what to look for, what to ask, and how Uncoil answers. */
export function Decide({ items = criteria }: { items?: readonly Criterion[] }) {
  const [at, setAt] = useState(0);
  const c = items[at];
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="bt-decide">
      <div className={WRAP}>
        <p className={`${LABEL} text-[#eceae3]/60`}>How to choose</p>
        <h2 id="bt-decide" className={`mt-6 max-w-4xl ${H2}`}>Five questions decide it.</h2>
        <div className="mt-10 grid gap-8 md:mt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div role="radiogroup" aria-label="Choose a question" className="grid content-start gap-3">
            {items.map((it, i) => (
              <button key={it.name} type="button" role="radio" aria-checked={i === at} onClick={() => setAt(i)} className={`flex min-h-14 items-center gap-4 border-2 border-[#eceae3] px-5 text-left transition-colors ${i === at ? "bg-[#eceae3] text-[#090909] shadow-[5px_5px_0_0_#f4d44d]" : "hover:bg-[#eceae3] hover:text-[#090909]"} ${ring}`}>
                <span className={`${LABEL} opacity-60`}>0{i + 1}</span>
                <span className="font-pixel text-xl tracking-[-0.04em]">{it.name}</span>
              </button>
            ))}
          </div>
          <div className="border-2 border-[#eceae3] p-6 md:p-8" aria-live="polite">
            <p className={`${LABEL} text-[#eceae3]/60`}>Look for</p>
            <p className={`mt-3 ${BODY}`}>{c.look}</p>
            <p className={`mt-8 ${LABEL} text-[#eceae3]/60`}>Ask any vendor</p>
            <p className="mt-3 border-l-2 border-[#eceae3] pl-4 font-mono text-sm leading-6">{c.ask}</p>
            <p className={`mt-8 ${LABEL} text-[#f4d44d]`}>How Uncoil answers</p>
            <p className={`mt-3 ${BODY}`}>{c.uncoil}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

const card = "group flex h-full flex-col border-2 border-[#090909] p-6 shadow-[5px_5px_0_0_#090909] transition-colors duration-200 hover:bg-[#090909] hover:text-[#eceae3]";

/** One card per tool: when to pick them. Uncoil is the one yellow card. */
export function Options({ tools }: { tools: readonly Comparison[] }) {
  return (
    <section className={`bg-[#eceae3] text-[#090909] ${SECTION}`} aria-labelledby="bt-options">
      <div className={WRAP}>
        <p className={`${LABEL} opacity-60`}>The options</p>
        <h2 id="bt-options" className={`mt-6 max-w-4xl ${H2}`}>Who each one fits.</h2>
        <p className={`mt-6 max-w-2xl opacity-75 ${BODY}`}>We make Uncoil, so read this with that in mind. Descriptions of other tools are short summaries; check their sites for current features and pricing.</p>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 md:mt-12 lg:grid-cols-3">
          <li>
            <Link href="/product/trace-viewer" className={`${card} bg-[#f4d44d] ${ring}`}>
              <h3 className={H3}>Uncoil</h3>
              <p className={`mt-4 ${LABEL}`}>Best when you</p>
              <p className="mt-2 flex-1 text-[15px] leading-6">Run agents and want managed tracing, cost, alerts and evaluation, with an EU region.</p>
              <p className={`mt-6 ${LABEL}`}>See the trace viewer</p>
            </Link>
          </li>
          {tools.map((c) => (
            <li key={c.slug}>
              <Link href={`/compare/${c.slug}`} className={`${card} bg-[#eceae3] ${ring}`}>
                <h3 className={H3}>{c.name}</h3>
                <p className={`mt-4 ${LABEL} opacity-60`}>Best when you</p>
                <ul className="mt-2 flex-1 space-y-2 text-[15px] leading-6">
                  {c.pickThem.slice(0, 2).map((p) => <li key={p}>{p}.</li>)}
                </ul>
                <p className={`mt-6 ${LABEL}`}>Uncoil vs {c.name}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

const Box = ({ title, lines, yellow }: { title: string; lines: readonly string[]; yellow?: boolean }) => (
  <div className={`border-2 border-[#eceae3] p-4 ${yellow ? "bg-[#f4d44d] text-[#090909] shadow-[5px_5px_0_0_#eceae3]" : ""}`}>
    <p className="font-pixel text-xl tracking-[-0.04em]">{title}</p>
    {lines.map((l) => <p key={l} className={`mt-1 ${LABEL} ${yellow ? "" : "text-[#eceae3]/60"}`}>{l}</p>)}
  </div>
);

const Wire = ({ label }: { label: string }) => (
  <div className="flex items-center justify-center gap-3 py-2 lg:flex-col lg:py-0" aria-hidden="true">
    <span className="h-1 w-10 bg-[#eceae3] lg:w-12" />
    <span className={`${LABEL} whitespace-nowrap text-[#eceae3]/60`}>{label}</span>
  </div>
);

/** Switching later: one OpenTelemetry stream feeds any backend, and two backends can run side by side. */
export function Portable() {
  return (
    <section className={`bg-[#090909] text-[#eceae3] ${SECTION}`} aria-labelledby="bt-portable">
      <div className={WRAP}>
        <p className={`${LABEL} text-[#eceae3]/60`}>Leaving later</p>
        <h2 id="bt-portable" className={`mt-6 max-w-4xl ${H2}`}>Keep the way out open.</h2>
        <p className={`mt-6 max-w-2xl text-[#eceae3]/75 ${BODY}`}>If your agent exports OpenTelemetry spans, changing tools is a new endpoint and key, not a rewrite. You can also send traces to two tools for a week and compare before you switch one off.</p>
        <div role="img" aria-label="Diagram: your agent exports OpenTelemetry spans over OTLP HTTP to Uncoil, and the same spans can keep going to your current tool for a week before you switch it off." className="mt-10 grid items-center gap-2 md:mt-12 lg:grid-cols-[1fr_auto_1fr_auto_1fr]">
          <Box title="Your agent" lines={["Model calls", "Tool calls", "OpenTelemetry spans"]} />
          <Wire label="OTLP HTTP" />
          <Box title="Uncoil" lines={["New endpoint", "New key"]} yellow />
          <Wire label="same spans" />
          <Box title="Your current tool" lines={["Keep it for a week", "Compare, then switch off"]} />
        </div>
        <p className="mt-8"><Link href="/switch" className={`${LABEL} underline underline-offset-4 hover:text-[#f4d44d] ${ring}`}>How switching works</Link></p>
      </div>
    </section>
  );
}
