"use client";

import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { useSelectSettingsTab } from "@/components/dashboard/settings-tab-context";

const COLUMNS = "grid-cols-[minmax(0,1fr)_150px_190px] max-md:grid-cols-1 max-md:gap-1";

/** Example events in the wording the project settings write. They are not read from the project. */
export const SAMPLE_AUDIT_EVENTS = [
  { action: "llm_connection.created", summary: 'Added model connection "Production" (openai)' },
  { action: "score_config.created", summary: 'Defined score "helpfulness"' },
  { action: "model_prices.updated", summary: "Saved 3 model prices" },
  { action: "batch.cancel_stuck", summary: "Close stuck runs: 12 runs, 2 skipped" },
] as const;

const BUTTON = "inline-flex h-9 items-center px-4 font-mono text-[11px] font-medium uppercase tracking-[0.12em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]";

export function AuditEmptyState({ onOpenTab }: { onOpenTab?: ((tab: string) => void) | null }) {
  return (
    <div data-testid="audit-empty">
      <h3 className="font-pixel text-4xl leading-none tracking-[-0.04em] text-[#E6E9EE]">Audit log</h3>
      <p className="mt-2 max-w-2xl text-sm text-[#8B93A1]">Records who joined, left or got another role in the workspace, and who changed API keys, project settings, alert rules, cost budgets, cost caps, the stop switch, model connections, model prices and scores, or ran batch actions on runs.</p>
      <div className="mt-6 grid border border-[#262C35] bg-[#0E1115] lg:grid-cols-2">
        <div className="flex flex-col gap-3 p-6 lg:border-r lg:border-[#1F242C]">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E6E9EE]">Nothing logged yet</p>
          <p className="text-sm leading-6 text-[#8B93A1]">No administrative activity has been recorded for this project yet. Changes to these settings will show up here.</p>
          {onOpenTab ? (
            <div className="flex flex-wrap gap-3 pt-2">
              <button type="button" onClick={() => onOpenTab("LLM Connections")} className={`${BUTTON} bg-[#F4D44D] text-[#090909] hover:bg-[#f7de70]`}>Open LLM Connections</button>
              <button type="button" onClick={() => onOpenTab("Scores")} className={`${BUTTON} border border-[#262C35] text-[#E6E9EE] hover:border-[#6B7380]`}>Open Scores</button>
            </div>
          ) : null}
        </div>
        <div className="min-w-0 border-t border-[#1F242C] p-6 lg:border-t-0">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B93A1]">What it will look like</p>
            <span className="bg-[#F4D44D] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-[#090909]">Sample · not your data</span>
          </div>
          <ul aria-hidden="true" className="mt-4 border-t border-[#1F242C]">
            {SAMPLE_AUDIT_EVENTS.map((event) => (
              <li key={event.action} className="border-b border-[#1F242C] py-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#6B7380]">{event.action}</p>
                <p className="mt-1 text-sm text-[#E6E9EE]">{event.summary}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/** Changes with no signed-in person behind them. */
const ACTOR_NAMES: Record<string, string> = { api_key: "API key", unknown: "Not known" };

export function AuditLogTable({ logs }: { logs: { _id: string; action: string; resource: string; summary: string; actorId: string; actorEmail?: string; createdAt: number }[] }) {
  return (
    <section className="border border-[#262C35] bg-[#0E1115]">
      <div className={`grid ${COLUMNS} border-b border-[#262C35] bg-[#111418] px-4 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-[#6B7380] max-md:hidden`}>
        <span>Event</span><span>Actor</span><span>Timestamp</span>
      </div>
      {logs.map((log) => (
        <div key={log._id} className={`grid ${COLUMNS} items-center border-b border-[#1F242C] px-4 py-4 last:border-b-0`}>
          <div><p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#8B93A1]">{log.action} · {log.resource}</p><p className="mt-1 text-sm text-[#E6E9EE]">{log.summary}</p></div>
          <span className="truncate font-mono text-[10px] text-[#8B93A1]">{log.actorEmail || ACTOR_NAMES[log.actorId] || log.actorId}</span>
          <time className="font-mono text-[10px] text-[#8B93A1]" dateTime={new Date(log.createdAt).toISOString()}>{new Date(log.createdAt).toLocaleString()}</time>
        </div>
      ))}
    </section>
  );
}

export function UncoilAuditLogs({ projectId }: { projectId: string }) {
  const logs = useQuery(api.auditLogs.listByProject, { projectId: projectId as Id<"projects">, limit: 100 });
  const openTab = useSelectSettingsTab();
  if (logs === undefined) return <p className="p-6 font-mono text-[10px] uppercase tracking-widest text-[#8B93A1]">Loading audit events…</p>;
  return logs.length === 0 ? <AuditEmptyState onOpenTab={openTab} /> : <AuditLogTable logs={logs} />;
}
