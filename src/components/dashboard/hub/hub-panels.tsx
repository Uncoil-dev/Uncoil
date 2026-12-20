"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { formatCost, relativeTime } from "@/components/dashboard/tracing/format";
import type { HubProjectSummary } from "@/lib/hub-summary";
import { tracingHref } from "@/lib/tracing-href";
import { attentionHref } from "./attention-items";

export type HubAlert = { _id: string; projectId: string; projectName: string; runId?: string; message: string; triggeredAt: string };
type Project = { _id: string; name: string };
type First = { title: string; detail: string; actions: { label: string; href: string }[] };

const dim = "text-[#9BA3AF]";
const panel = "border border-[#1F242C] bg-[#0E1115]";
const head = "flex items-center justify-between gap-3 border-b border-[#1F242C] px-3 py-2.5";

/** The one thing across every project to look at first: the newest open alert, then the project with the most failed runs, then one that stopped sending. */
export function firstAcross(projects: Project[], summaries: Map<string, HubProjectSummary>, alerts: HubAlert[], now: number): First | null {
  const open = (id: string, name: string) => ({ label: `Open ${name}`, href: `/dashboard/${id}` });
  const alert = alerts[0];
  if (alert) {
    const others = new Set(alerts.filter((a) => a.projectId !== alert.projectId).map((a) => a.projectId)).size;
    return {
      title: `${alert.projectName}: ${alert.message}`,
      detail: `Alert opened ${relativeTime(alert.triggeredAt, now)}. ${others ? `${others} other project${others === 1 ? " has" : "s have"} open alerts too.` : "No other project has an open alert."}`,
      actions: [...(alert.runId ? [{ label: "Open the run", href: attentionHref(alert.projectId, alert.runId) }] : []), open(alert.projectId, alert.projectName)],
    };
  }
  const named = projects.flatMap((p) => { const s = summaries.get(p._id); return s ? [{ ...p, s }] : []; });
  const worst = named.filter((p) => p.s.failed24h > 0).sort((a, b) => b.s.failed24h - a.s.failed24h)[0];
  if (worst) {
    return {
      title: `${worst.name}: ${worst.s.failed24h} failed run${worst.s.failed24h === 1 ? "" : "s"} in 24 hours`,
      detail: `That is ${Math.max(1, Math.round((100 * worst.s.failed24h) / Math.max(worst.s.runs24h, worst.s.failed24h)))}% of its ${worst.s.runs24h.toLocaleString()} runs.`,
      actions: [{ label: "Open the failed runs", href: tracingHref(worst._id, 1, { status: "error" }) }, open(worst._id, worst.name)],
    };
  }
  const stopped = named.find((p) => p.s.runs24h === 0 && p.s.prevRuns24h > 0);
  if (stopped) {
    return {
      title: `${stopped.name} stopped sending runs`,
      detail: `It sent ${stopped.s.prevRuns24h.toLocaleString()} the day before and none in the last 24 hours.`,
      actions: [{ label: "Check its setup", href: `/dashboard/${stopped._id}/quickstart` }, open(stopped._id, stopped.name)],
    };
  }
  return null;
}

export function FirstAcross({ first, loading }: { first: First | null; loading: boolean }) {
  if (loading) return <div className="h-[92px] animate-pulse border border-[#1F242C] bg-[#111418]" aria-hidden />;
  const body = first ?? { title: "Nothing needs you right now", detail: "No open alerts, failed runs or projects that stopped sending.", actions: [] };
  return (
    <section className={panel} aria-labelledby="hub-first-title">
      <div className={head}><h2 className="text-[13px] font-medium">{first ? "Do this first" : "All clear"}</h2></div>
      <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-3 shadow-[inset_3px_0_0_#F4D44D]">
        <div className="min-w-0 flex-1 basis-[280px]">
          <h3 id="hub-first-title" className="text-[15px] font-medium">{body.title}</h3>
          <p className={`mt-1 text-[12.5px] leading-relaxed ${dim}`}>{body.detail}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {body.actions.map((a, i) => (
            <Link key={a.href} href={a.href} className={i === 0
              ? "bg-[#F4D44D] px-3 py-1.5 font-mono text-[12px] text-[#090909] shadow-[3px_3px_0_#E6E9EE] hover:bg-[#ffe066] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E6E9EE]"
              : "border border-[#262C35] px-3 py-1.5 font-mono text-[12px] text-[#E6E9EE] hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none"}>{a.label}</Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className={panel} aria-label={title}><div className={head}><h2 className="text-[13px] font-medium">{title}</h2></div>{children}</section>;
}

/** Open alerts across projects, newest first, each opening its run or its project. */
export function AlertsAcross({ alerts, now }: { alerts: HubAlert[] | undefined; now: number }) {
  return (
    <Panel title="Open alerts">
      {!alerts ? <p className={`px-3 py-3 text-[12.5px] ${dim}`}>Loading…</p> : alerts.length === 0 ? <p className={`px-3 py-3 text-[12.5px] ${dim}`}>None open.</p> : (
        <ul>
          {alerts.slice(0, 5).map((a) => (
            <li key={a._id} className="border-t border-[#161A20] first:border-t-0">
              <Link href={a.runId ? attentionHref(a.projectId, a.runId) : `/dashboard/${a.projectId}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-2 text-[12.5px] hover:bg-[#13171C] focus-visible:bg-[#13171C] focus-visible:outline-none">
                <span className="min-w-0 truncate">{a.message} <span className={dim}>{a.projectName}</span></span>
                <span className={`font-mono text-[11px] ${dim}`}>{relativeTime(a.triggeredAt, now)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** One bar per project, biggest first: spend in the last 24 hours, or this month's share of the shared span pool. */
export function ShareBars({ title, rows, href, loading }: { title: string; rows: { id: string; name: string; value: number; label: string }[]; href: (id: string) => string; loading: boolean }) {
  const shown = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value).slice(0, 5);
  const top = shown[0]?.value ?? 0;
  return (
    <Panel title={title}>
      {loading ? <div className="m-3 h-14 animate-pulse bg-[#111418]" aria-hidden /> : shown.length === 0 ? <p className={`px-3 py-3 text-[12.5px] ${dim}`}>Nothing yet.</p> : (
        <ul className="grid gap-1 px-3 py-2.5">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={href(r.id)} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 py-0.5 font-mono text-[12px] hover:text-white focus-visible:underline focus-visible:outline-none">
                <span className="truncate">{r.name}</span>
                <span className="h-[5px] bg-[#161A20]" aria-hidden><span className="block h-full bg-[#9BA3AF]" style={{ width: `${(100 * r.value) / top}%` }} /></span>
                <span className="text-right">{r.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

