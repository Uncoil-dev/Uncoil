import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { KIT, spritePaths } from "@/components/marketing/home/kit";
import { BODY, H2, LABEL, SECTION, WRAP } from "@/components/marketing/home/ui";

/** What a run turns into once Uncoil has it; each icon is the sprite the homepage uses for it. */
export const RECORDS = [
  ["Trace", "Every model call and tool call, in order.", "steps"],
  ["Cost and quality", "What each run cost and how it did.", "report"],
  ["Alerts", "A message when a run goes wrong.", "alerts"],
  ["Release checks", "Your agent tested before a release ships.", "loops"],
] as const;

/** The four ways a run reaches Uncoil, each with the real lines from the docs. */
export const WAYS_IN = [
  ["TypeScript SDK", "/docs/quickstart", "steps", ['import { traceAgent } from "@uncoil.dev/sdk";', 'traceAgent(answer, {', '  name: "support-agent" });']],
  ["Python SDK", "/docs/python", "loops", ["from uncoil import trace_agent", '@trace_agent(name="support-agent")', "def answer(question): ..."]],
  ["OpenTelemetry", "/docs/integrations", "search", ["POST eu.cloud.uncoil.dev/api/otel", "Authorization: Bearer <key>", "OTLP HTTP JSON, 1,000 spans"]],
  ["Ingestion API", "/docs/api", "secrets", ["POST eu.cloud.uncoil.dev/api/ingest", "Authorization: Bearer <key>", "one JSON span per request"]],
] as const;

/** Where the project is public, with the command that installs it. */
export const PLACES = [
  ["GitHub", "Source code", "git clone https://github.com/Uncoil-dev/Uncoil"],
  ["npm", "@uncoil.dev/sdk", "npm install @uncoil.dev/sdk"],
  ["PyPI", "uncoil-sdk", "pip install uncoil-sdk"],
] as const;

const BOX = "border-2 shadow-[6px_6px_0_0_var(--sh)] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-4";
const ON_INK = `${BOX} border-[#eceae3] [--sh:#eceae3] hover:bg-[#eceae3] hover:text-[#090909]`;
const ON_CREAM = `${BOX} border-[#090909] bg-[#090909] text-[#eceae3] [--sh:#090909] hover:bg-[#eceae3] hover:text-[#090909]`;

function Title({ id, children }: { id: string; children: string }) {
  return <h2 id={id} className={`${H2} max-w-4xl`}>{children}</h2>;
}

/** A kit sprite drawn on the shared 12-pixel grid in the box's own colours. */
function Icon({ id, className = "size-9" }: { id: string; className?: string }) {
  const sprite = KIT.find((k) => k.id === id)!.sprite;
  const d = spritePaths(sprite);
  return (
    <svg viewBox="0 0 12 12" className={`${className} shrink-0 [shape-rendering:crispEdges]`} aria-hidden="true">
      <path d={d.cream} fill="currentColor" />
      <path d={d.yellow} fill="#f4d44d" />
    </svg>
  );
}

const ROWS = [
  ["search-docs", "tool", "w-[22%]", "ml-0"],
  ["chat", "llm", "w-[58%]", "ml-[24%]"],
] as const;

/** A labelled example run: the quickstart's two steps as a small waterfall. */
function ExampleRun() {
  return (
    <figure className={`${ON_INK} bg-[#090909] p-5 md:p-6`} aria-label="An example run with two steps, search-docs and chat">
      <figcaption className={`${LABEL} flex justify-between text-[#eceae3]/60`}><span>Example run</span><span>support-agent</span></figcaption>
      <div className="mt-6 space-y-4">
        {ROWS.map(([name, type, w, ml], i) => (
          <div key={name}>
            <p className="flex justify-between font-mono text-xs"><span>{name}</span><span className="opacity-60">{type}</span></p>
            <div className="mt-2 h-4 bg-[#eceae3]/15"><div className={`h-4 ${w} ${ml} ${i === 1 ? "bg-[#f4d44d]" : "bg-[#eceae3]"}`} /></div>
          </div>
        ))}
      </div>
      <ul className="mt-8 grid gap-x-6 gap-y-4 border-t-2 border-current pt-5 sm:grid-cols-2">
        {RECORDS.map(([name, text, icon]) => (
          <li key={name} className="flex items-start gap-3">
            <Icon id={icon} className="size-8" />
            <span><span className={`block ${LABEL}`}>{name}</span><span className="mt-1 block text-[13px] leading-5 opacity-70">{text}</span></span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** Section 1: what Uncoil is, shown as one run and what is kept from it. */
export function WhatItIs() {
  return (
    <section aria-labelledby="about-what" className={`bg-[#090909] text-[#eceae3] ${SECTION} md:pt-20`}>
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-20`}>
        <div>
          <p className={`${LABEL} text-[#f4d44d]`}>What it is</p>
          <Title id="about-what">See what your agent did.</Title>
          <p className={`mt-8 max-w-xl text-[#eceae3]/80 ${BODY}`}>Uncoil helps engineering teams see what their AI agents did. It records each run as a trace of model calls and tool calls, tracks cost and quality, sends alerts and checks releases before they ship.</p>
        </div>
        <ExampleRun />
      </div>
    </section>
  );
}

/** Section 2: how a team gets its runs in, with the real lines for each way. */
export function WaysIn() {
  return (
    <section aria-labelledby="about-in" className={`bg-[#eceae3] text-[#090909] ${SECTION} md:pt-20`}>
      <div className={WRAP}>
        <p className={`${LABEL} text-black/60`}>How it gets your runs</p>
        <Title id="about-in">Four ways in.</Title>
        <ul className="mt-10 grid gap-8 md:grid-cols-2">
          {WAYS_IN.map(([name, href, icon, lines]) => (
            <li key={name}>
              <Link href={href} className={`${ON_CREAM} block p-5 outline-[#090909]`}>
                <span className="flex items-center gap-3"><Icon id={icon} /><span className={LABEL}>{name}</span><ArrowRight className="ml-auto size-4" aria-hidden="true" /></span>
                <code className="mt-5 block overflow-x-auto whitespace-pre font-mono text-[12px] leading-5 sm:text-[13px]">{lines.join("\n")}</code>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Section 3: where the project is public, plus a note for visitors who wanted another company named Uncoil. */
export function FindUs({ profiles }: { profiles: readonly string[] }) {
  return (
    <section aria-labelledby="about-find" className={`bg-[#090909] text-[#eceae3] ${SECTION} md:pb-24 md:pt-20`}>
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[1.2fr_1fr] lg:gap-20`}>
        <div>
          <p className={`${LABEL} text-[#f4d44d]`}>Check us out</p>
          <Title id="about-find">Real code, public packages.</Title>
          <ul className="mt-10 grid gap-6">
            {PLACES.map(([where, name, cmd], i) => (
              <li key={where}>
                <a href={profiles[i]} rel="noopener" className={`${ON_INK} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4`}>
                  <span><span className={`block ${LABEL} opacity-60`}>{where}</span><span className="mt-1 block font-pixel text-2xl leading-none tracking-[-0.05em]">{name}</span></span>
                  <code className="font-mono text-[12px] opacity-80 sm:text-[13px]">{cmd}</code>
                </a>
              </li>
            ))}
          </ul>
        </div>
        <aside className="self-end border-2 border-[#f4d44d] bg-[#f4d44d] p-6 text-[#090909] shadow-[6px_6px_0_0_#eceae3]">
          <p className={LABEL}>Looking for another Uncoil?</p>
          <p className="mt-4 text-base leading-7">The name is shared by other companies. This site, uncoil.dev, is the AI agent observability product. If you searched for something unrelated to AI agents, you may be looking for a different business.</p>
        </aside>
      </div>
    </section>
  );
}
