"use client";

import { useState } from "react";
import { KIT } from "../kit";
import { copyText } from "../copy-prompt";
import { AGENTS, promptFor, type Agent } from "../prompt";
import { Fig, Frame, Mark, Pixel, Section, kitSprite } from "./base";

/** Spend per day split by model for two weeks: a steady fortnight with one day a planner looped. */
const DAYS = [[3.1, 1.2], [3.4, 1.1], [2.9, 1.4], [3.8, 1.3], [4.1, 1.9], [2.2, 0.9], [2.0, 0.8], [3.6, 1.5], [3.9, 1.6], [4.4, 2.1], [4.2, 1.8], [9.4, 3.1], [3.7, 1.4], [3.3, 1.2]] as const;

export function CostFrame() {
  const max = 13;
  const total = DAYS.reduce((a, [x, y]) => a + x + y, 0);
  return (
      <Frame title="Costs · last 14 days" meta={`$${total.toFixed(2)} total`}>
        <div className="flex h-48 items-end gap-1.5" role="img" aria-label="Daily spend by model for 14 days. Day 12 is about three times a normal day.">
          {DAYS.map(([a, b], i) => (
            <div key={i} className="flex flex-1 flex-col justify-end" aria-hidden="true">
              <div className="bg-[#eceae3]/35" style={{ height: `${(b / max) * 192}px` }} />
              <div className={i === 11 ? "bg-[#eceae3]" : "bg-[#eceae3]/60"} style={{ height: `${(a / max) * 192}px` }} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex justify-between font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70"><span>14 days ago</span><span>Day 12: one planner looped</span><span>Today</span></div>
      </Frame>
  );
}

const EVIDENCE = [["run_8f21 · step 3", "reset after 2.10 s", "2 h ago"], ["run_c36b · step 3", "reset after 2.04 s", "5 h ago"], ["run_a901 · step 5", "reset after 2.31 s", "1 d ago"]] as const;

export function EvidenceFrame() {
  return (
      <Frame title="Cause · search_kb ConnectionError" meta="486 runs">
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">Summary</p>
        <p className="mt-2 font-sans text-[15px] leading-6">The index client opens a new connection for every call. The pool drops idle connections after 30 s, so the first call after a quiet minute is reset.</p>
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">Suggested fix</p>
        <p className="mt-2 border-l-4 border-[#eceae3] pl-3 font-sans text-[15px] leading-6">Reuse one client for the whole process and retry once on a reset before the step fails.</p>
        <p className="mt-5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70">Evidence</p>
        <ul className="mt-2 divide-y divide-[#eceae3]/25 border-y border-[#eceae3]/25 font-mono text-[12px]">
          {EVIDENCE.map(([a, b, c]) => <li key={a} className="flex justify-between gap-3 py-2.5"><span>{a}</span><span className="hidden text-[#eceae3]/70 sm:inline">{b}</span><span className="text-[#eceae3]/70">{c}</span></li>)}
        </ul>
      </Frame>
  );
}

const RELEASES = [["v1.13.0", "12,410", 3.8, "–"], ["v1.14.0", "13,022", 4.1, "RateLimitError"], ["v1.14.1", "12,874", 5.3, "–"], ["v1.14.2", "9,305", 5.4, "–"]] as const;

export function ReleaseSection() {
  return (
    <Section id="release" on="ink" layout="stack" title={<>Did the new release break <Mark>anything?</Mark></>} text="Every run carries its release. Compare the failure rate before and after a deploy, and see which error groups appeared with it." href="/product/lifecycle" link="Releases and gates">
      <Frame title="Failure rate by release" meta="Last 4 releases">
        <table className="w-full border-collapse text-left font-sans text-[15px]">
          <thead><tr className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#eceae3]/70"><th scope="col" className="pb-3 font-normal">Release</th><th scope="col" className="pb-3 font-normal">Runs</th><th scope="col" className="w-[38%] pb-3 font-normal">Failed</th><th scope="col" className="pb-3 text-right font-normal">New group</th></tr></thead>
          <tbody>
            {RELEASES.map(([r, n, rate, g]) => (
              <tr key={r} className="border-t border-[#eceae3]/25">
                <th scope="row" className="py-3 font-mono text-[13px] font-normal">{r}</th>
                <td className="py-3 font-mono text-[13px] tabular-nums">{n}</td>
                <td className="py-3 pr-3"><span className="flex items-center gap-2"><span className="h-3 bg-[#eceae3]" style={{ width: `${rate * 14}%` }} /><span className="font-mono text-[12px] tabular-nums">{rate}%</span></span></td>
                <td className="py-3 text-right font-mono text-[12px]">{g}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Frame>
      <Fig>The rate rose with v1.14.0 and v1.14.1</Fig>
    </Section>
  );
}

const FIRST_SENTENCE = (s: string) => s.split(". ")[0].replace(/\.$/, "") + ".";

export function PartsSection() {
  return (
    <Section id="parts" on="ink" layout="stack" title={<>Everything around the <Mark>trace.</Mark></>} text="Costs, error groups, alerts, search, reports and loops all read the same recorded steps, so there is one thing to learn." href="/product/trace-viewer" link="The trace viewer">
      <Frame title="What is inside" meta="Six parts">
        <ul className="grid gap-px bg-[#eceae3]/25 sm:grid-cols-2 lg:grid-cols-3">
          {KIT.map((k) => (
            <li key={k.id} className="bg-[#090909] p-5">
              <Pixel rows={k.sprite} />
              <p className="mt-4 font-sans text-lg font-semibold leading-6">{k.title}</p>
              <p className="mt-2 font-sans text-[15px] leading-6 text-[#eceae3]/85">{FIRST_SENTENCE(k.body)}</p>
            </li>
          ))}
        </ul>
      </Frame>
    </Section>
  );
}

const STACK = [["OpenAI", "init() once at startup"], ["Anthropic", "init() once at startup"], ["LangChain and LangGraph", "Python: covered by init(). TypeScript: one callback handler"], ["Vercel AI SDK", "One middleware"], ["OpenTelemetry", "An OTLP HTTP JSON exporter and your project key"], ["Python and TypeScript", "uncoil-sdk and @uncoil.dev/sdk"]] as const;

export function StackSection() {
  return (
    <Section id="stack" on="cream" layout="stack" title={<>Does it work with my <Mark>stack?</Mark></>} text="One init() call traces OpenAI and Anthropic. LangChain, the Vercel AI SDK and any OpenTelemetry exporter each take a few lines." href="/integrations" link="All integrations">
      <Frame title="Setup by framework" meta="From the SDK docs">
        <ul className="grid gap-px bg-[#eceae3]/25 sm:grid-cols-2 lg:grid-cols-3">
          {STACK.map(([n, l]) => <li key={n} className="bg-[#090909] p-5"><p className="font-sans text-lg font-semibold">{n}</p><p className="mt-2 font-mono text-[12px] leading-5 text-[#eceae3]/80">{l}</p></li>)}
        </ul>
      </Frame>
    </Section>
  );
}

export function AgentSetupSection() {
  const [agent, setAgent] = useState<Agent>(AGENTS[0]);
  const [copied, setCopied] = useState(false);
  async function copy() {
    setCopied(await copyText(promptFor(agent)));
    window.setTimeout(() => setCopied(false), 1600);
  }
  return (
    <Section id="agent-setup" on="ink" layout="split" art={kitSprite("search")} title={<>Let your coding <Mark>agent</Mark> set it up.</>} text="Copy one prompt into Claude Code, Cursor or Codex. It installs the SDK, signs you in, adds the init() call and sends a first trace." href="/docs/agent-setup" link="The setup guide">
      <Frame title="Setup prompt" meta={agent}>
        <div role="tablist" aria-label="Coding agent" className="mb-4 flex gap-2">
          {AGENTS.map((a) => <button key={a} role="tab" type="button" aria-selected={a === agent} onClick={() => setAgent(a)} className={`border-2 border-[#eceae3] px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3] ${a === agent ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"}`}>{a}</button>)}
        </div>
        <pre className="max-h-[17rem] overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-5 text-[#eceae3]/90">{promptFor(agent)}</pre>
        <button type="button" onClick={copy} className="mt-4 min-h-11 border-2 border-[#eceae3] px-4 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]">{copied ? "Copied" : "Copy the prompt"}</button>
      </Frame>
      <Fig note="The real prompt">The same text the Start free button copies</Fig>
    </Section>
  );
}
