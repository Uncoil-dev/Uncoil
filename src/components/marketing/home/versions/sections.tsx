"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { appHref } from "@/lib/app-links";
import { plans } from "@/lib/pricing-plans";
import { BY_HAND } from "../prompt";
import { FAQS } from "../faq";
import { RunMeter } from "../new-sections/guard-section";
import { Caption, Mark, NS_BODY, NS_H2, NsSection, Window } from "./kit";
import { CostMock, FixMock, AgentPromptMock, IssueMock, TraceMock } from "./mocks";

const free = plans.find((p) => p.id === "free")!;
const LINK = "inline-flex min-h-11 items-center gap-2 font-sans text-base font-medium underline underline-offset-4 hover:text-[#f4d44d]";

function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={LINK}>
      {children} <ArrowRight className="size-4" aria-hidden="true" />
    </Link>
  );
}

/* ------------------------------------------------------------------ proof rail */

const WORKS_WITH = ["OpenAI", "Anthropic", "LangChain", "LangGraph", "Vercel AI SDK", "OpenTelemetry"];
const FACTS = [
  ["MIT", "code is public on GitHub"],
  [`${free.spans}`, "free spans a month, no card"],
  ["3 lines", "to trace an agent"],
  ["Frankfurt", "EU region for stored traces"],
];

/** A plain strip under the hero: the stack it traces and four facts a buyer checks first. */
export function ProofRail() {
  return (
    <section aria-label="Works with and facts" className="border-t border-[#eceae3]/15 bg-[#090909] px-5 py-8 text-[#eceae3] md:px-10 md:py-10">
      <div className="mx-auto grid w-full max-w-[1200px] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-center">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#eceae3]/70">Traces what you already run</p>
          <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 font-sans text-lg font-medium">
            {WORKS_WITH.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-[#eceae3]/15 md:grid-cols-4">
          {FACTS.map(([a, b]) => (
            <div key={a} className="bg-[#090909] px-4 py-3">
              <dt className="font-sans text-2xl font-semibold tracking-tight text-[#f4d44d]">{a}</dt>
              <dd className="mt-1 font-sans text-[13px] leading-5 text-[#eceae3]/75">{b}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ question tabs */

const QUESTIONS = [
  { q: "What did my agent actually do?", a: "Every model call, tool call and retrieval of a run on one time axis. Click a step to see what went in and what came out.", visual: <TraceMock />, href: "/product/trace-viewer", more: "The trace viewer" },
  { q: "Why did this run fail?", a: "Failed steps fold into named groups with a count, the runs that prove it and a fix you can paste into your coding agent.", visual: <IssueMock />, href: "/product/failures", more: "Failures and causes" },
  { q: "What is it costing me?", a: "Spend per model, per day and per run, with an alert when a day jumps.", visual: <CostMock />, href: "/product/cost-dashboard", more: "The cost dashboard" },
  { q: "Can I stop it before it burns money?", a: "A cost cap, a loop stop and a kill switch run inside your code and refuse the step that would cross the line.", visual: <RunMeter />, href: "/product/runtime-control", more: "Runtime control" },
] as const;

/** Buyer questions on the left, the product's answer drawn on the right. Arrow keys move between questions. */
export function QuestionTabs() {
  const [i, setI] = useState(0);
  const id = useId();
  const cur = QUESTIONS[i];
  function key(e: React.KeyboardEvent) {
    const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + QUESTIONS.length) % QUESTIONS.length;
    setI(n);
    document.getElementById(`${id}-t${n}`)?.focus();
  }
  return (
    <NsSection id="v-questions" kicker="What you can answer">
      <h2 id="v-questions-title" className={`mt-6 max-w-[40rem] ${NS_H2}`}>
        Four questions you ask <Mark>every time an agent misbehaves.</Mark>
      </h2>
      <div className="mt-12 grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
        <div role="tablist" aria-orientation="vertical" aria-label="Questions" onKeyDown={key} className="flex flex-col">
          {QUESTIONS.map((x, n) => (
            <button
              key={x.q}
              id={`${id}-t${n}`}
              role="tab"
              type="button"
              aria-selected={n === i}
              aria-controls={`${id}-p`}
              tabIndex={n === i ? 0 : -1}
              onClick={() => setI(n)}
              className={`border-l-[3px] py-4 pl-5 pr-2 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${n === i ? "border-[#f4d44d]" : "border-[#eceae3]/20 hover:border-[#eceae3]/60"}`}
            >
              <span className={`block font-sans text-xl font-semibold leading-6 ${n === i ? "" : "text-[#eceae3]/65"}`}>{x.q}</span>
              {n === i && <span className="mt-2 block font-sans text-[15px] leading-6 text-[#eceae3]/85">{x.a}</span>}
              {n === i && <span className="mt-3 block"><More href={x.href}>{x.more}</More></span>}
            </button>
          ))}
        </div>
        <div id={`${id}-p`} role="tabpanel" aria-labelledby={`${id}-t${i}`} className="min-w-0">
          {cur.visual}
          <Caption>Example run on the demo data. Click around.</Caption>
        </div>
      </div>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ platform diagram */

function Node({ title, items, accent }: { title: string; items: readonly string[]; accent?: boolean }) {
  return (
    <div className={`min-w-0 border p-4 ${accent ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]/30 bg-[#111110]"}`}>
      <p className="font-sans text-base font-semibold">{title}</p>
      <ul className={`mt-3 space-y-1.5 font-mono text-[12px] ${accent ? "text-[#090909]/85" : "text-[#eceae3]/75"}`}>
        {items.map((t) => <li key={t}>{t}</li>)}
      </ul>
    </div>
  );
}

function Arrow({ label, back }: { label: string; back?: boolean }) {
  return (
    <div className="flex items-center justify-center gap-2 py-1 font-mono text-[11px] text-[#eceae3]/70 lg:flex-col lg:py-0" aria-hidden="true">
      <span className="hidden lg:block">{label}</span>
      <svg viewBox="0 0 48 12" className={`hidden h-3 w-12 lg:block ${back ? "rotate-180" : ""}`}><path d="M0 6h44M38 1l6 5-6 5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      <svg viewBox="0 0 12 40" className={`h-10 w-3 lg:hidden ${back ? "rotate-180" : ""}`}><path d="M6 0v34M1 28l5 6 5-6" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      <span className="lg:hidden">{label}</span>
    </div>
  );
}

/** How the pieces connect: your agent, the SDK or an OTLP exporter, Uncoil, and what comes back out. */
export function PlatformDiagram() {
  return (
    <NsSection id="v-platform" kicker="How it fits your stack">
      <h2 id="v-platform-title" className={`mt-6 max-w-[42rem] ${NS_H2}`}>
        One line in your code, <Mark>everything after it is automatic.</Mark>
      </h2>
      <p className={`mt-6 max-w-[38rem] ${NS_BODY}`}>You do not move your agent or put a proxy in front of it. The SDK records each step from inside your process and sends it to Uncoil.</p>
      <div className="mt-12 grid items-stretch gap-2 lg:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1.25fr)_7rem_minmax(0,1fr)] lg:gap-0">
        <Node title="Your agent" items={["OpenAI and Anthropic calls", "LangChain / LangGraph", "Vercel AI SDK", "Any code that emits OTel spans"]} />
        <Arrow label="init() or OTLP" />
        <Node accent title="Uncoil" items={["Trace viewer: every step", "Costs per model and day", "Error groups with a fix", "Ask AI about any run", "Spend Guard: cap, loop stop, kill"]} />
        <Arrow label="you get" />
        <Node title="What comes out" items={["Email and Slack alerts", "A fix to paste into your coding agent", "A report you can print", "JSON export of all your data"]} />
      </div>
      <div className="mt-2 flex justify-center lg:justify-start lg:pl-[calc(11%)]">
        <div className="flex items-center gap-3 border border-dashed border-[#f4d44d] px-4 py-2 font-mono text-[12px] text-[#f4d44d]">
          <span aria-hidden="true">↺</span> Spend Guard sends a stop back into your agent, inside your own process
        </div>
      </div>
      <p className="mt-8 font-sans text-[15px] text-[#eceae3]/75">Traces are stored in a database we run in Frankfurt. The security page lists every place data passes through.</p>
      <div className="mt-4 flex flex-wrap gap-x-8"><More href="/integrations">All integrations</More><More href="/security">Where data lives</More></div>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ bento */

const SVG = "h-28 w-full text-[#eceae3]";
function Art({ children }: { children: ReactNode }) {
  return <svg viewBox="0 0 240 112" className={SVG} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">{children}</svg>;
}
const ART: Record<string, ReactNode> = {
  trace: (
    <Art>
      <rect x="8" y="10" width="224" height="14" /><rect x="28" y="34" width="70" height="14" /><rect x="80" y="58" width="120" height="14" stroke="#f4d44d" fill="#f4d44d" /><rect x="108" y="82" width="60" height="14" />
      <path d="M18 24v17h10M18 41v24h62" />
    </Art>
  ),
  cost: (
    <Art>
      {[30, 44, 36, 58, 40, 88, 46].map((h, i) => <rect key={i} x={14 + i * 32} y={104 - h} width="22" height={h} fill={i === 5 ? "#f4d44d" : "none"} stroke={i === 5 ? "#f4d44d" : "currentColor"} />)}
      <path d="M8 40h224" strokeDasharray="4 4" stroke="#f4d44d" />
    </Art>
  ),
  groups: (
    <Art>
      {[0, 1, 2].map((r) => <g key={r}><rect x="8" y={10 + r * 34} width="224" height="26" stroke={r === 0 ? "#f4d44d" : "currentColor"} /><path d={`M18 ${23 + r * 34}h${[96, 60, 40][r]}`} /><path d={`M${200 - r * 4} ${23 + r * 34}h22`} stroke="#f4d44d" strokeWidth="3" /></g>)}
    </Art>
  ),
  ask: (
    <Art>
      <rect x="8" y="10" width="150" height="28" /><path d="M20 24h100" /><rect x="82" y="50" width="150" height="50" fill="#f4d44d" stroke="#f4d44d" /><path d="M94 66h110M94 80h70" stroke="#090909" />
    </Art>
  ),
  guard: (
    <Art>
      <rect x="8" y="40" width="224" height="18" /><rect x="8" y="40" width="168" height="18" fill="currentColor" /><path d="M200 24v50" stroke="#f4d44d" strokeWidth="4" /><path d="M8 90h160" strokeDasharray="3 5" />
    </Art>
  ),
  alert: (
    <Art>
      <path d="M8 90 40 80 72 84 104 60 136 66 168 30 200 40 232 20" /><circle cx="168" cy="30" r="7" fill="#f4d44d" stroke="#f4d44d" /><rect x="120" y="70" width="112" height="30" />
    </Art>
  ),
};
const CARDS = [
  { k: "trace", t: "Trace viewer", d: "Each step of a run on one timeline, with its inputs and outputs.", href: "/product/trace-viewer", wide: true },
  { k: "groups", t: "Error groups", d: "Thousands of failures become a short list with counts.", href: "/product/failures" },
  { k: "cost", t: "Costs", d: "Per model, per day and per run, before the invoice.", href: "/product/cost-dashboard" },
  { k: "ask", t: "Ask AI", d: "Ask why a run failed and get the cause and a fix.", href: "/product/llm-calls" },
  { k: "guard", t: "Spend Guard", d: "Cost cap, loop stop and kill switch in your own code.", href: "/product/runtime-control", wide: true },
  { k: "alert", t: "Alerts", d: "Email and Slack when a failure rate or a bill jumps.", href: "/product/reports" },
] as const;

/** A grid of the product's parts, each with a small line drawing of what it looks like. */
export function Bento() {
  return (
    <NsSection id="v-bento" kicker="What is inside">
      <h2 id="v-bento-title" className={`mt-6 max-w-[40rem] ${NS_H2}`}>
        Six things you open <Mark>when an agent goes wrong.</Mark>
      </h2>
      <ul className="mt-12 grid gap-px bg-[#eceae3]/20 sm:grid-cols-2 lg:grid-cols-4">
        {CARDS.map((c) => (
          <li key={c.k} className={`bg-[#090909] ${"wide" in c ? "lg:col-span-2" : ""}`}>
            <Link href={c.href} className="group flex h-full flex-col p-5 transition-colors hover:bg-[#eceae3]/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] md:p-6">
              <span className="font-sans text-xl font-semibold">{c.t}</span>
              <span className="mt-2 font-sans text-[15px] leading-6 text-[#eceae3]/80">{c.d}</span>
              <span className="mt-6 block transition-transform duration-300 group-hover:-translate-y-1">{ART[c.k]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ trace deep dive */

const NOTES = [
  ["Every step", "Model calls, tool calls and retrievals share one time axis."],
  ["Red marks the break", "The failed step is the only red on the page."],
  ["Click for detail", "Inputs, outputs, tokens, cost and the error text."],
];

/** A large trace with three plain notes: the one picture that explains the product. */
export function TraceDeepDive() {
  return (
    <NsSection id="v-trace" kicker="The trace">
      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:items-center lg:gap-14">
        <div>
          <h2 id="v-trace-title" className={NS_H2}>
            See the run <Mark>the way it happened.</Mark>
          </h2>
          <ol className="mt-8 space-y-5">
            {NOTES.map(([a, b], n) => (
              <li key={a} className="flex gap-4">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center bg-[#f4d44d] font-mono text-sm text-[#090909]">{n + 1}</span>
                <p className="font-sans text-base leading-6"><span className="font-semibold">{a}. </span><span className="text-[#eceae3]/80">{b}</span></p>
              </li>
            ))}
          </ol>
          <div className="mt-6"><More href="/demo">Open a run in the live demo</More></div>
        </div>
        <div><TraceMock /><Caption>Example run. Click a step.</Caption></div>
      </div>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ fix hand-off */

/** From the cause to a changed file: the fix as a diff and as a prompt your coding agent can run. */
export function FixHandoff() {
  return (
    <NsSection id="v-fix" kicker="From cause to fix">
      <div className="mt-6 max-w-[44rem]">
        <h2 id="v-fix-title" className={NS_H2}>
          The answer comes <Mark>ready to apply.</Mark>
        </h2>
        <p className={`mt-6 ${NS_BODY}`}>Each cause arrives with the evidence behind it and a change you can read in a minute. Paste it into Claude Code, Cursor or Codex, and re-run the failing example.</p>
      </div>
      <div className="mt-12 grid gap-6 lg:grid-cols-2">
        <AgentPromptMock />
        <FixMock />
      </div>
      <Caption>Example cause and change for the demo data.</Caption>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ setup */

const STEPS3 = [
  ["Install", "One package, one key."],
  ["Call init()", "Once, at startup. OpenAI and Anthropic calls are traced with no wrapping."],
  ["Open the run", "The first trace shows up in seconds, with its cost."],
];

/** Three steps and the code for each language. */
export function Setup3() {
  const [lang, setLang] = useState<(typeof BY_HAND)[number]["id"]>("ts");
  const l = BY_HAND.find((b) => b.id === lang)!;
  return (
    <NsSection id="v-setup" kicker="Setup">
      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-14">
        <div>
          <h2 id="v-setup-title" className={NS_H2}>
            Tracing in <Mark>three steps.</Mark>
          </h2>
          <ol className="mt-8 space-y-6">
            {STEPS3.map(([a, b], n) => (
              <li key={a} className="flex gap-4">
                <span className="font-mono text-2xl tabular-nums text-[#f4d44d]">0{n + 1}</span>
                <p className="font-sans text-base leading-6"><span className="block text-lg font-semibold">{a}</span><span className="text-[#eceae3]/80">{b}</span></p>
              </li>
            ))}
          </ol>
          <a href={appHref("/sign-up")} className="mt-8 inline-flex min-h-12 items-center gap-2 bg-[#f4d44d] px-6 font-sans text-base font-semibold text-[#090909] hover:bg-[#eceae3]">
            Start free <ArrowRight className="size-4" aria-hidden="true" />
          </a>
          <p className="mt-3 font-sans text-sm text-[#eceae3]/70">No card. {free.spans} spans a month.</p>
        </div>
        <Window title="Setup" meta={l.note}>
          <div role="tablist" aria-label="Language" className="flex border-b border-[#eceae3]/15 font-sans text-sm">
            {BY_HAND.map((b) => (
              <button key={b.id} role="tab" type="button" aria-selected={b.id === lang} onClick={() => setLang(b.id)} className={`px-4 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] ${b.id === lang ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/70 hover:text-[#eceae3]"}`}>{b.label}</button>
            ))}
          </div>
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-6 text-[#eceae3]/90"><code>{`$ ${l.shell.replace(/\n/g, "\n$ ")}\n\n${l.code}`}</code></pre>
        </Window>
      </div>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ faq */

/** The questions buyers ask, in plain sans on the dark ground. */
export function FaqDark() {
  return (
    <NsSection id="v-faq" kicker="Questions">
      <h2 id="v-faq-title" className={`mt-6 ${NS_H2}`}>Before you sign up.</h2>
      <div className="mt-10 divide-y divide-[#eceae3]/15 border-y border-[#eceae3]/15">
        {FAQS.map(([q, a]) => (
          <details key={q} className="group py-1">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-6 font-sans text-lg font-medium focus-visible:outline-2 focus-visible:outline-[#f4d44d] [&::-webkit-details-marker]:hidden">
              {q}
              <span className="font-mono text-xl text-[#f4d44d] group-open:hidden" aria-hidden="true">+</span>
              <span className="hidden font-mono text-xl text-[#f4d44d] group-open:inline" aria-hidden="true">−</span>
            </summary>
            <p className="max-w-[44rem] pb-5 font-sans text-base leading-7 text-[#eceae3]/85">{a}</p>
          </details>
        ))}
      </div>
    </NsSection>
  );
}

/* ------------------------------------------------------------------ one run, step by step (version C) */

const WALK = [
  { n: "01", t: "It runs.", d: "A support agent answers a customer. Uncoil records every step as it happens.", v: <TraceMock compact ok /> },
  { n: "02", t: "It breaks.", d: "Step 3 fails twice with the same error. The answer the customer gets is wrong.", v: <TraceMock /> },
  { n: "03", t: "You see why.", d: "The failure joins a group of 486 and a cause is written next to it.", v: <IssueMock /> },
  { n: "04", t: "You fix it.", d: "The change is a few lines. Hand it to your coding agent as a prompt.", v: <FixMock /> },
  { n: "05", t: "It cannot repeat.", d: "A cost cap and a loop stop refuse the step that would run away, and the day's cost shows it.", v: <><RunMeter /><div className="mt-4"><CostMock /></div></> },
] as const;

/** One failed run told in five panels: a sticky list on the left, the product on the right. */
export function RunWalk() {
  return (
    <NsSection id="v-walk" kicker="One run, start to finish">
      <h2 id="v-walk-title" className={`mt-6 max-w-[42rem] ${NS_H2}`}>
        What happens <Mark>after the agent gets it wrong.</Mark>
      </h2>
      <div className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,0.6fr)_minmax(0,1.4fr)] lg:gap-16">
        <ol className="hidden lg:sticky lg:top-28 lg:block lg:self-start">
          <li className="space-y-3">
            {WALK.map((w) => (
              <a key={w.n} href={`#walk-${w.n}`} className="flex items-baseline gap-4 font-sans text-xl font-semibold text-[#eceae3]/70 hover:text-[#eceae3]">
                <span className="font-mono text-sm text-[#f4d44d]">{w.n}</span>{w.t}
              </a>
            ))}
          </li>
        </ol>
        <div className="space-y-20">
          {WALK.map((w) => (
            <div key={w.n} id={`walk-${w.n}`} className="scroll-mt-24">
              <p className="font-mono text-sm text-[#f4d44d]">{w.n}</p>
              <h3 className="mt-1 font-sans text-3xl font-semibold tracking-[-0.03em]">{w.t}</h3>
              <p className={`mt-3 max-w-[34rem] ${NS_BODY}`}>{w.d}</p>
              <div className="mt-6">{w.v}</div>
            </div>
          ))}
        </div>
      </div>
      <Caption>One example run on the demo data.</Caption>
    </NsSection>
  );
}
