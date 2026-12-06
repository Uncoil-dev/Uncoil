"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Mark, NS_BODY, NS_H2, NsSection } from "./kit";

/** Three groups from the Uncoil demo project: count, where it fails, the message with values blanked, and its spread over releases. */
const GROUPS = [
  {
    count: 486,
    where: "search_kb",
    type: "ConnectionError",
    message: "search_kb could not reach the knowledge index (connection reset by peer, request <id>).",
    releases: "since v1.12.3 · still in v1.14.1",
    raw: [
      "connection reset by peer, request 8f21a0c4",
      "connection reset by peer, request c36b9e17",
      "connection reset by peer, request a901e552",
    ],
    fix: "The index client opens a new connection per call and the pool drops idle ones after 30 s. Reuse one client and retry once on a reset before failing the step.",
  },
  {
    count: 178,
    where: "lookup_order",
    type: "ValidationError",
    message: "order_id 'ORD-<n>' was not found for customer cust_<id>.",
    releases: "since v1.13.0 · still in v1.14.2-rc",
    raw: [
      "order_id 'ORD-68462' was not found for customer cust_7a01",
      "order_id 'ORD-10482' was not found for customer cust_19ce",
      "order_id 'ORD-2231' was not found for customer cust_7a01",
    ],
    fix: "The agent passes the order number the user typed, with the ORD- prefix. The tool expects digits only. Strip the prefix in the tool, or say so in its description.",
  },
  {
    count: 167,
    where: "gpt-4.1-mini",
    type: "RateLimitError",
    message: "429 Too Many Requests: rate limit reached on tokens per minute.",
    releases: "since v1.14.0",
    raw: [
      "429: retry after 5s (request d2860384)",
      "429: retry after 3s (request 51b7f0aa)",
      "429: retry after 6s (request 0c9e4d21)",
    ],
    fix: "v1.14.0 sends the whole chat history on every classify call. Send only the last message to the classifier and honour the retry-after header.",
  },
] as const;

/** Trial section: every failure folded into a few named groups, each with its own suggested fix. */
export function GroupsSection() {
  const [open, setOpen] = useState(0);
  const g = GROUPS[open];
  return (
    <NsSection id="ns-groups" kicker="Error groups">
      <div className="mt-6 max-w-[46rem]">
        <h2 id="ns-groups-title" className={NS_H2}>
          See <Mark>what keeps breaking</Mark>, not just one bad run.
        </h2>
        <p className={`mt-6 ${NS_BODY}`}>
          Uncoil folds every failed step into a short list of problems. Ids, emails, links and numbers are ignored, so a
          thousand timeouts land in one row with a count, the release it started in, and a fix you can paste.
        </p>
      </div>
      <div className="mt-12 grid grid-cols-1 border border-[#eceae3]/20 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <ul aria-label="Error groups" className="divide-y divide-[#eceae3]/15">
          {GROUPS.map((item, i) => {
            const active = i === open;
            return (
              <li key={item.where}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => setOpen(i)}
                  className={`flex w-full gap-4 px-4 py-4 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#f4d44d] md:px-5 ${active ? "bg-[#eceae3] text-[#090909]" : "hover:bg-[#eceae3]/5"}`}
                >
                  <span className={`w-14 shrink-0 font-mono text-xl tabular-nums ${active ? "" : "text-[#f4d44d]"}`}>{item.count}</span>
                  <span className="min-w-0">
                    <span className="block font-mono text-[13px]">{item.where} · {item.type}</span>
                    <span className={`mt-1 block font-sans text-[15px] leading-6 ${active ? "text-[#090909]/80" : "text-[#eceae3]/80"}`}>{item.message}</span>
                    <span className={`mt-2 block font-mono text-[11px] ${active ? "text-[#090909]/60" : "text-[#eceae3]/55"}`}>{item.releases}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="border-t border-[#eceae3]/20 p-5 lg:border-l lg:border-t-0 md:p-6" aria-live="polite">
          <p className="font-sans text-sm font-semibold text-[#eceae3]/70">{g.count} runs, one problem. A few of them:</p>
          <ul className="mt-3 space-y-1 font-mono text-[12px] text-[#eceae3]/70">
            {g.raw.map((r) => <li key={r} className="truncate">{r}</li>)}
          </ul>
          <p className="mt-6 font-sans text-sm font-semibold">Suggested fix</p>
          <p className="mt-2 border-l-[3px] border-[#f4d44d] pl-4 font-sans text-base leading-7">{g.fix}</p>
          <p className="mt-4 font-mono text-[11px] text-[#eceae3]/55">Example answer on the demo data. Click a group to switch.</p>
        </div>
      </div>
      <Link href="/demo" className="mt-8 inline-flex min-h-11 items-center gap-2 font-sans text-base font-medium underline underline-offset-4 hover:text-[#f4d44d]">
        Open the groups in the live demo <ArrowRight className="size-4" aria-hidden="true" />
      </Link>
    </NsSection>
  );
}
