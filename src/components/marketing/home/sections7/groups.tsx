"use client";

import { useState } from "react";
import { copyText } from "../copy-prompt";
import { Fig, Frame, Mark, Section } from "./base";

const RELEASES = ["v1.12.1", "v1.12.3", "v1.13.0", "v1.14.0", "v1.14.1", "v1.14.2"] as const;

/** Three groups from the demo project: count, step, error type, the message with ids blanked, and the release it started in. */
const GROUPS = [
  {
    count: 486, step: "search_kb", type: "ConnectionError", since: 1,
    message: "search_kb could not reach the knowledge index (connection reset by peer, request <id>).",
    raw: ["request 8f21a0c4", "request c36b9e17", "request a901e552"],
    fix: "The index client opens a new connection per call and the pool drops idle ones after 30 s. Reuse one client and retry once on a reset before failing the step.",
  },
  {
    count: 178, step: "lookup_order", type: "ValidationError", since: 2,
    message: "order_id 'ORD-<n>' was not found for customer cust_<id>.",
    raw: ["ORD-68462 · cust_7a01", "ORD-10482 · cust_19ce", "ORD-2231 · cust_7a01"],
    fix: "The agent passes the order number as the user typed it, with the ORD- prefix. The tool expects digits only. Strip the prefix in the tool, or say so in its description.",
  },
  {
    count: 167, step: "gpt-4.1-mini", type: "RateLimitError", since: 3,
    message: "429 Too Many Requests: rate limit reached on tokens per minute.",
    raw: ["retry after 5s · d2860384", "retry after 3s · 51b7f0aa", "retry after 6s · 0c9e4d21"],
    fix: "Since v1.14.0 the whole chat history goes to the classifier on every call. Send only the last message and honour the retry-after header.",
  },
] as const;

/** What keeps breaking: every failed step folded into a short list, with the cause and a fix for the picked group. */
export function GroupsSection() {
  const [open, setOpen] = useState(0);
  const [copied, setCopied] = useState(false);
  const g = GROUPS[open];
  async function copy() {
    const ok = await copyText(`Fix the failure group "${g.step} · ${g.type}" (${g.count} runs, first seen in ${RELEASES[g.since]}).\n${g.fix}\nThen re-run a failing example and confirm the step passes.`);
    setCopied(ok);
    window.setTimeout(() => setCopied(false), 1600);
  }
  return (
    <Section
      id="groups" on="cream" layout="stack"
      title={<>831 errors. <Mark>Three</Mark> causes.</>}
      text="Ids, emails and numbers are ignored, so hundreds of timeouts land in one row with a count, the release it started in and a fix you can paste."
      href="/demo/project/tracing"
      link="Open the groups in the live demo"
    >
      <Frame title="Error groups" meta="Demo project" className="[&>div]:p-0">
        <div className="grid lg:grid-cols-2">
          <ul aria-label="Error groups" className="grid grid-rows-3 divide-y-2 divide-[#eceae3] border-b-2 border-[#eceae3] lg:border-b-0 lg:border-r-2">
            {GROUPS.map((x, i) => {
              const on = i === open;
              return (
                <li key={x.step}>
                  <button type="button" aria-pressed={on} onClick={() => setOpen(i)} className={`flex h-full w-full items-start gap-4 px-4 py-5 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[#eceae3] ${on ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/10"}`}>
                    <span className="w-[4.5rem] shrink-0 font-mono text-3xl tabular-nums">{x.count}</span>
                    <span className="min-w-0 font-mono text-[12px]"><span className="block text-[13px]">{x.step}</span><span className={`mt-1 block ${on ? "text-[#090909]/75" : "text-[#eceae3]/65"}`}>{x.type}</span></span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="p-4 md:p-5" aria-live="polite">
            <p className="font-sans text-[15px] leading-6">{g.message}</p>
            <ul className="mt-3 space-y-1 font-mono text-[11px] text-[#eceae3]/65">{g.raw.map((r) => <li key={r} className="truncate">{r}</li>)}</ul>
            <ol className="mt-5 grid grid-cols-6 gap-[3px]" aria-label={`First seen in ${RELEASES[g.since]}, still happening in ${RELEASES[RELEASES.length - 1]}`}>
              {RELEASES.map((r, i) => (
                <li key={r} className="min-w-0">
                  <span className={`block h-3 ${i >= g.since ? "bg-[#eceae3]" : "bg-[#eceae3]/15"}`} />
                  <span className={`mt-1 block truncate font-mono text-[9px] ${i === g.since ? "" : "text-[#eceae3]/50"}`}>{r}</span>
                </li>
              ))}
            </ol>
            <p className="mt-5 border-l-4 border-[#eceae3] pl-3 font-sans text-[15px] leading-6">{g.fix}</p>
            <button type="button" onClick={copy} className="mt-5 min-h-11 border-2 border-[#eceae3] px-4 font-mono text-[11px] uppercase tracking-[0.14em] transition-colors hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#eceae3]">
              {copied ? "Copied" : "Copy for my coding agent"}
            </button>
          </div>
        </div>
      </Frame>
      <Fig>Three groups, first seen strip under each</Fig>
    </Section>
  );
}
