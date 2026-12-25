"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { relativeTime } from "@/components/dashboard/tracing/format";
import type { HubProjectSummary } from "@/lib/hub-summary";
import { homeTracingHref } from "@/lib/tracing-href";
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
      actions: [{ label: "Open the failed runs", href: homeTracingHref(worst._id, 1, { status: "error" }) }, open(worst._id, worst.name)],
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
    <section className={`${panel} flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 shadow-[inset_3px_0_0_#F4D44D]`} aria-labelledby="hub-first-title">
      <h2 className={`shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] ${dim}`}>{first ? "Do this first" : "All clear"}</h2>
      <p className="min-w-0 flex-1 basis-[320px] text-[13px]">
        <span id="hub-first-title" className="font-medium">{body.title}</span> <span className={dim}>{body.detail}</span>
      </p>
      {body.actions.length ? (
        <div className="flex flex-wrap gap-1.5">
          {body.actions.map((a, i) => (
            <Link key={a.href} href={a.href} className={i === 0
              ? "bg-[#F4D44D] px-3 py-1.5 font-mono text-[12px] text-[#090909] shadow-[3px_3px_0_#E6E9EE] hover:bg-[#ffe066] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E6E9EE]"
              : "border border-[#262C35] px-3 py-1.5 font-mono text-[12px] text-[#E6E9EE] hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none"}>{a.label}</Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className={panel} aria-label={title}><div className={head}><h2 className="text-[13px] font-medium">{title}</h2></div>{children}</section>;
}

/** One bar per project, biggest first: spend in the last 24 hours, or this month's share of the shared span pool. */
export function ShareBars({ title, rows, href, loading }: { title: string; rows: { id: string; name: string; value: number; label: string; /** List the row even when its value is 0. */ show?: boolean }[]; href: (id: string) => string; loading: boolean }) {
  const shown = rows.filter((r) => r.value > 0 || r.show).sort((a, b) => b.value - a.value).slice(0, 5);
  const top = shown[0]?.value ?? 0;
  return (
    <Panel title={title}>
      {loading ? <div className="m-3 h-14 animate-pulse bg-[#111418]" aria-hidden /> : shown.length === 0 ? <p className={`px-3 py-3 text-[12.5px] ${dim}`}>Nothing yet.</p> : (
        <ul className="grid gap-1 px-3 py-2.5">
          {shown.map((r) => (
            <li key={r.id}>
              <Link href={href(r.id)} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 py-0.5 font-mono text-[12px] hover:text-white focus-visible:underline focus-visible:outline-none">
                <span className="truncate">{r.name}</span>
                <span className="h-[5px] bg-[#161A20]" aria-hidden><span className="block h-full bg-[#9BA3AF]" style={{ width: `${top ? (100 * r.value) / top : 0}%` }} /></span>
                <span className="text-right">{r.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

