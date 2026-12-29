"use client";

import { useQuery } from "convex/react";
import { SettingsBlock, SettingsLoading, SettingsRow } from "@/components/dashboard/settings/settings-ui";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";

const COLUMNS = "grid-cols-[minmax(0,1fr)_150px_190px] max-md:grid-cols-1 max-md:gap-1";

/** Example events in the wording the project settings write. They are not read from the project. */
export const SAMPLE_AUDIT_EVENTS = [
  { action: "llm_connection.created", summary: 'Added model connection "Production" (openai)' },
  { action: "score_config.created", summary: 'Defined score "helpfulness"' },
  { action: "model_prices.updated", summary: "Saved 3 model prices" },
  { action: "batch.cancel_stuck", summary: "Close stuck runs: 12 runs, 2 skipped" },
] as const;

const WHAT = "Records who joined, left or got another role in the workspace, and who changed API keys, project settings, alert rules, cost budgets, cost caps, the stop switch, model connections, model prices and scores, or ran batch actions on runs.";

export function AuditEmptyState() {
  return (
    <div data-testid="audit-empty" className="grid gap-7">
      <SettingsBlock title="Nothing logged yet" text={WHAT}>
        <SettingsRow name="The first change to this project will show up here." />
      </SettingsBlock>
      <SettingsBlock title="Sample, not your data">
        <ul aria-hidden="true" className="divide-y divide-[#1F242C] opacity-70">
          {SAMPLE_AUDIT_EVENTS.map((event) => (
            <li key={event.action} className="px-4 py-2.5">
              <p className="text-[13px] text-[#E6E9EE]">{event.summary}</p>
              <p className="mt-0.5 font-mono text-[11px] text-[#8B93A1]">{event.action}</p>
            </li>
          ))}
        </ul>
      </SettingsBlock>
    </div>
  );
}

/** Changes with no signed-in person behind them. */
const ACTOR_NAMES: Record<string, string> = { api_key: "API key", unknown: "Not known" };

export function AuditLogTable({ logs }: { logs: { _id: string; action: string; resource: string; summary: string; actorId: string; actorEmail?: string; createdAt: number }[] }) {
  return (
    <section className="border border-[#262C35] bg-[#0E1115]">
      <div className={`grid ${COLUMNS} border-b border-[#262C35] bg-[#111418] px-4 py-3 text-[12px] text-[#8B93A1] max-md:hidden`}>
        <span>Event</span><span>Who</span><span>When</span>
      </div>
      {logs.map((log) => (
        <div key={log._id} className={`grid ${COLUMNS} items-center border-b border-[#1F242C] px-4 py-2.5 last:border-b-0`}>
          <div><p className="font-mono text-[11px] text-[#8B93A1]">{log.action} · {log.resource}</p><p className="mt-1 text-[13px] text-[#E6E9EE]">{log.summary}</p></div>
          <span className="truncate font-mono text-[11px] text-[#8B93A1]">{log.actorEmail || ACTOR_NAMES[log.actorId] || log.actorId}</span>
          <time className="font-mono text-[11px] text-[#8B93A1]" dateTime={new Date(log.createdAt).toISOString()}>{new Date(log.createdAt).toLocaleString()}</time>
        </div>
      ))}
    </section>
  );
}

export function UncoilAuditLogs({ projectId }: { projectId: string }) {
  const logs = useQuery(api.auditLogs.listByProject, { projectId: projectId as Id<"projects">, limit: 100 });
  if (logs === undefined) return <SettingsLoading />;
  return logs.length === 0 ? <AuditEmptyState /> : <AuditLogTable logs={logs} />;
}
