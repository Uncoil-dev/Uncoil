"use client";

import { useEffect, useState } from "react";
import { PageTitle } from "@/components/dashboard/page-title";
import { DaysPicker } from "@/components/dashboard/days-picker";
import { EmptyNotice } from "../empty/empty-notice";
import { CostsError } from "../costs/costs-error";
import { UnpricedNote } from "../costs/unpriced-note";
import { compactNumber } from "../tracing/format";
import { encodeValues } from "../tracing/facet-filter";
import { formatCostUsd as money } from "@/lib/cost-breakdown";
import type { CodingAgentRow, CodingAgentSummary } from "@/lib/coding-agents";

const AGENT_NAMES: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", opencode: "OpenCode" };
const POLL_MS = 30_000;
const spent = (usd: number, unknownSteps: number | undefined) => (!unknownSteps ? money(usd) : usd > 0 ? `${money(usd)} + unknown` : "cost unknown");
/** Matches CODING_AGENT_DAYS on the server, kept here so the page does not pull in the query code. */
const RANGES = [7, 30, 90] as const;

/** Input split into what was sent fresh, written to the cache and read back from it, then the answer. */
export function tokenSlices(totals: CodingAgentSummary["totals"]) {
  const fresh = Math.max(0, totals.inputTokens - totals.cacheReadTokens - totals.cacheWriteTokens);
  return [
    { label: "New input", tokens: fresh, color: "#F4D44D", note: "full price" },
    { label: "Cache writes", tokens: totals.cacheWriteTokens, color: "#9AA3B2", note: "a little over full price" },
    { label: "Cache reads", tokens: totals.cacheReadTokens, color: "#454C58", note: "about a tenth of the price" },
    { label: "Output", tokens: totals.outputTokens, color: "#E6E9EE", note: "the most per token" },
  ].filter((slice) => slice.tokens > 0);
}

export function CodingAgentsHome({ projectId }: { projectId: string }) {
  const [days, setDays] = useState<number>(30);
  const [tick, setTick] = useState(0);
  const [data, setData] = useState<CodingAgentSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const project = `/dashboard/${encodeURIComponent(projectId)}`;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}/coding-agents?days=${days}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error ?? "Could not load coding agent spend");
        setData(body as CodingAgentSummary);
        setError(null);
      })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load coding agent spend"); });
    return () => controller.abort();
  }, [projectId, days, tick]);

  // Refresh quietly while the tab is visible; spend moves at the pace of coding sessions, so every 30 seconds is enough.
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex min-h-svh flex-col bg-[#0B0D10] font-[family-name:var(--font-geist-sans)] text-[13px] text-[#E6E9EE]">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#1F242C] px-4 py-2">
        <PageTitle>Coding agents</PageTitle>
        <p className="hidden text-xs text-[#6B7380] md:block">What Claude Code, Codex and OpenCode cost, and where the tokens go.</p>
        <div className="ml-auto"><DaysPicker value={days} options={RANGES} onChange={setDays} /></div>
      </header>

      {error ? <CostsError message={error} onRetry={() => setTick((n) => n + 1)} /> : null}

      {!data && !error ? (
        <div className="grid gap-4 p-4" aria-busy="true"><div className="h-40 animate-pulse bg-[#111418]" /><div className="h-56 animate-pulse bg-[#111418]" /></div>
      ) : data ? <CodingAgentsView data={data} project={project} /> : null}
    </div>
  );
}

/** The page body for one loaded summary; split out so it renders without a network. */
export function CodingAgentsView({ data, project }: { data: CodingAgentSummary; project: string }) {
  const { totals, days } = data;
  const costsHref = (by: string, param: string, key: string) => `${project}/costs?${new URLSearchParams({ range: `${days}d`, by, [param]: encodeValues([key]) })}`;
  const slices = tokenSlices(totals);
  const sliceTotal = slices.reduce((sum, slice) => sum + slice.tokens, 0);
  if (!totals.turns) return (
    <div className="m-4"><EmptyNotice title="No coding agent sessions yet" description={`Nothing from Claude Code, Codex or OpenCode in the last ${days} days. Add the tracing plugin and every turn shows up here.`}
      action="Set up Claude Code" href="/docs/claude-code-observability" /></div>
  );
  return (
    <main className="grid grid-cols-[minmax(0,1fr)]">
      {totals.unknownCostSteps ? <UnpricedNote projectId={decodeURIComponent(project.split("/").pop() ?? "")} unknownSteps={totals.unknownCostSteps} /> : null}
      <section aria-label="Spend summary" className="grid grid-cols-[minmax(0,1fr)] border-b border-[#1F242C] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="border-b border-[#1F242C] p-5 lg:border-b-0 lg:border-r">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#6B7380]">Coding agent spend · last {days} days</div>
          <div className="mt-2 font-mono text-[44px] font-medium leading-none tracking-tight text-[#F4D44D] sm:text-[56px]" data-testid="coding-spend">
            {!totals.unknownCostSteps ? money(totals.costUsd) : totals.costUsd > 0 ? <>{money(totals.costUsd)} <span className="text-2xl">+ unknown</span></> : "unknown"}
          </div>
          <p className="mt-3 font-mono text-xs text-[#8B93A1]">{data.agents.map((agent) => `${AGENT_NAMES[agent.key] ?? agent.key} ${spent(agent.costUsd, agent.unknownCostSteps)}`).join(" · ")}</p>
          <dl className="mt-6 grid grid-cols-2 gap-px border border-[#1F242C] bg-[#1F242C] font-mono text-xs">
            {[
              ["Sessions", compactNumber(totals.sessions)],
              ["Per session", totals.sessions ? spent(totals.costUsd / totals.sessions, totals.unknownCostSteps) : "–"],
              ["Turns", compactNumber(totals.turns)],
              ["People", totals.people ? compactNumber(totals.people) : "–"],
              ["Tool calls", compactNumber(totals.toolCalls)],
              ["Failed tool calls", compactNumber(totals.toolErrors)],
            ].map(([label, value]) => (
              <div key={label} className="bg-[#0E1115] px-3 py-2.5"><dt className="text-[10px] uppercase tracking-wider text-[#6B7380]">{label}</dt><dd className="mt-1 truncate text-[#E6E9EE]">{value}</dd></div>
            ))}
          </dl>
          <section aria-label="Where tokens go" className="mt-6">
            <div className="flex flex-wrap items-baseline gap-x-3"><h2 className="text-sm font-semibold">Where tokens go</h2><span className="font-mono text-xs text-[#6B7380]">{compactNumber(sliceTotal)} tokens</span></div>
            <div className="mt-3 flex h-6 w-full overflow-hidden bg-[#111418]" role="img" aria-label={slices.map((slice) => `${slice.label} ${Math.round((slice.tokens / sliceTotal) * 100)}%`).join(", ")}>
              {slices.map((slice) => <div key={slice.label} style={{ width: `${(slice.tokens / sliceTotal) * 100}%`, background: slice.color }} />)}
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2">
              {slices.map((slice) => (
                <li key={slice.label} className="flex items-start gap-2">
                  <span aria-hidden="true" className="mt-1 size-2.5 shrink-0" style={{ background: slice.color }} />
                  <span><span className="font-medium">{slice.label}</span> <span className="font-mono text-xs text-[#C9CED6]">{Math.round((slice.tokens / sliceTotal) * 100)}% · {compactNumber(slice.tokens)}</span><span className="block text-xs text-[#6B7380]">{slice.note}</span></span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div className="p-5">
          <h2 className="text-sm font-semibold">Savings tips</h2>
          <p className="mt-1 text-xs text-[#8B93A1]">Read from these {days} days of turns. No AI call, nothing guessed.</p>
          {data.tips.length ? (
            <ul className="mt-4 grid gap-2">
              {data.tips.map((tip) => (
                <li key={tip.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border border-[#262C35] bg-[#0E1115] px-4 py-3">
                  <span className="font-medium">{tip.title}</span>
                  <span className="font-mono text-xs text-[#F4D44D]">{tip.savingUsd ? `save ~${money(tip.savingUsd)}` : ""}</span>
                  <span className="col-span-2 mt-1 text-xs leading-5 text-[#8B93A1]">{tip.detail}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-4 border border-[#262C35] bg-[#0E1115] px-4 py-3 text-xs text-[#8B93A1]">Nothing stands out. Model choice, cache use and session length all look healthy.</p>}
        </div>
      </section>


      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-2">
        <Ranked title="Costliest sessions" empty="No session ids yet." rows={data.sessions} total={totals.costUsd} countLabel="turns"
          name={(row) => `${row.key.slice(0, 8)}${row.detail ? ` · ${row.detail.slice(5)}` : ""}`} href={(row) => costsHref("session", "sessionId", row.key)} />
        <Ranked title="Spend by repo" empty="No repo names yet. The Claude Code and Codex plugins add one from the folder you work in." rows={data.repos} total={totals.costUsd} countLabel="sessions"
          name={(row) => row.key.slice(5)} href={(row) => costsHref("repo", "tag", row.key)} />
      </div>
    </main>
  );
}

function Ranked({ title, empty, rows, total, countLabel, name, href }: {
  title: string; empty: string; rows: CodingAgentRow[]; total: number; countLabel: string; name: (row: CodingAgentRow) => string; href: (row: CodingAgentRow) => string;
}) {
  return (
    <section aria-label={title} className="border-b border-[#1F242C] px-5 py-4 lg:odd:border-r">
      <h2 className="text-sm font-semibold">{title}</h2>
      {rows.length ? (
        <ol className="mt-3 grid gap-1 font-mono text-xs">
          {rows.map((row) => (
            <li key={row.key}>
              <a href={href(row)} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 px-1 py-1.5 hover:bg-[#111418] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F4D44D]">
                <span className="truncate text-[#8AB4FF]">{name(row)}</span>
                <span className="text-[#6B7380]">{row.count} {countLabel}</span>
                <span className="min-w-20 whitespace-nowrap text-right text-[#E6E9EE]">{spent(row.costUsd, row.unknownCostSteps)}</span>
                <span aria-hidden="true" className="col-span-3 mt-1 h-1 bg-[#111418]"><span className="block h-full bg-[#F4D44D]" style={{ width: `${total > 0 ? Math.max(1, (row.costUsd / total) * 100) : 0}%` }} /></span>
              </a>
            </li>
          ))}
        </ol>
      ) : <p className="mt-3 text-xs text-[#8B93A1]">{empty}</p>}
    </section>
  );
}
