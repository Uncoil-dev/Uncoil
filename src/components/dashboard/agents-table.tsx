"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { errorRate, type AgentRow } from "@/lib/agent-table";

const usd = (value: number) => (value >= 100 ? `$${value.toFixed(0)}` : value >= 1 ? `$${value.toFixed(2)}` : `$${value.toFixed(3)}`);
const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`);
const percent = (value: number) => `${(value * 100).toFixed(value > 0 && value < 0.1 ? 1 : 0)}%`;

/** Per-agent summary for the last 7 days; each name opens that agent's runs in Tracing. */
export function AgentsTableView({ agents, tracingPath }: { agents: AgentRow[] | null | undefined; tracingPath: string }) {
  const head = "px-3 py-2 font-mono text-[10px] font-normal uppercase tracking-widest text-zinc-500";
  return (
    <section aria-label="Agents" className="border border-[#262C35] bg-[#0E1115]">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#1F242C] px-4 py-3">
        <h3 className="font-pixel text-xl tracking-[-0.04em] text-zinc-100">Agents</h3>
        <p className="font-mono text-[11px] text-[#8B93A1]">Last 7 days · busiest first</p>
      </div>
      {agents === undefined ? (
        <p className="px-5 py-4 font-mono text-xs text-zinc-400">Loading agents…</p>
      ) : agents === null ? (
        <p className="px-5 py-4 font-mono text-xs text-zinc-400">Agent numbers are unavailable right now.</p>
      ) : agents.length === 0 ? (
        <p className="px-5 py-4 font-mono text-xs text-zinc-400">No named agents ran in the last 7 days. Name your traces to see them here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] font-mono text-xs">
            <thead>
              <tr className="border-b border-zinc-800">
                <th className={`${head} text-left`}>Agent</th>
                {["Runs", "Cost", "Error rate", "p50", "p99"].map((name) => <th key={name} className={`${head} text-right`}>{name}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {agents.map((agent) => {
                const rate = errorRate(agent);
                return (
                  <tr key={agent.name}>
                    <td className="max-w-[16rem] truncate px-3 py-2.5">
                      <Link href={`${tracingPath}?range=7d&traceName=${encodeURIComponent(agent.name)}`} className="text-zinc-100 hover:underline">{agent.name}</Link>
                    </td>
                    <td className="px-3 py-2.5 text-right text-zinc-300">{agent.runs.toLocaleString("en-US")}</td>
                    <td className="px-3 py-2.5 text-right text-zinc-300">{usd(agent.costUsd)}</td>
                    <td className={`px-3 py-2.5 text-right ${rate >= 0.1 ? "text-[#f4d44d]" : "text-zinc-300"}`}>{percent(rate)}</td>
                    <td className="px-3 py-2.5 text-right text-zinc-300">{seconds(agent.p50DurationMs)}</td>
                    <td className="px-3 py-2.5 text-right text-zinc-300">{seconds(agent.p99DurationMs)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Loads the project's agent summary and shows it. */
export function AgentsTable({ projectId }: { projectId: string }) {
  const [agents, setAgents] = useState<AgentRow[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetch(`/api/projects/${projectId}/agents`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: { agents: AgentRow[] } | null) => { if (live) setAgents(body?.agents ?? null); })
      .catch(() => { if (live) setAgents(null); });
    return () => { live = false; };
  }, [projectId]);
  return <AgentsTableView agents={agents} tracingPath={`/dashboard/${projectId}/tracing`} />;
}
