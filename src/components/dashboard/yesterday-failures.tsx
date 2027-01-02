"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DailyChange, DailyFailureDigest, DaySummary } from "@/lib/daily-failures";
import { SignalBadge } from "./dashboard-primitives";

const CHANGE_LABEL: Record<DailyChange, string> = { new: "New", up: "Up", down: "Down", same: "Steady" };

function plural(count: number, word: string) {
  return `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
}

function percent(value: number) {
  return `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`;
}

/** One headline number with its change against the day before; for failures and cost, up is bad. */
function Headline({ label, value, change }: { label: string; value: string; change: number | null }) {
  const flat = change === null || Math.abs(change) < 0.05;
  const bad = !flat && change > 0 && label !== "Runs";
  return (
    <div className="px-5 py-4">
      <p className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">{label}</p>
      <p className="mt-1 font-mono text-lg text-zinc-100">{value}</p>
      <p className={`font-mono text-[11px] ${flat ? "text-zinc-500" : bad ? "text-[#f4d44d]" : "text-zinc-300"}`}>
        {change === null ? "No day before" : flat ? "Steady" : `${change > 0 ? "Up" : "Down"} ${Math.round(Math.abs(change) * 100)}%`}
      </p>
    </div>
  );
}

function Headlines({ summary }: { summary: DaySummary }) {
  if (summary.traces === 0) return <p className="border-b border-zinc-800 px-5 py-4 font-mono text-xs text-zinc-400">Quiet day: no runs yesterday.</p>;
  return (
    <div className="grid grid-cols-3 divide-x divide-zinc-800 border-b border-zinc-800">
      <Headline label="Runs" value={summary.traces.toLocaleString("en-US")} change={summary.tracesChange} />
      <Headline label="Failed" value={percent(summary.failureRate)} change={summary.failureRateChange} />
      <Headline label="Cost" value={`$${summary.costUsd.toFixed(summary.costUsd < 10 ? 2 : 0)}`} change={summary.costChange} />
    </div>
  );
}

/** The daily briefing: who it hit, how it moved against the day before, and the likely fix. */
export function YesterdayFailuresView({ projectId, digest, tracingPath = `/dashboard/${projectId}/tracing` }: { projectId: string; digest: DailyFailureDigest | null | undefined; tracingPath?: string }) {
  const href = (errorGroup?: string) => {
    const params = new URLSearchParams({ from: String(digest?.from ?? 0), to: String(digest?.to ?? 0), failedOnly: "1" });
    if (errorGroup) params.set("errorGroup", errorGroup);
    else params.set("panel", "errors");
    return `${tracingPath}?${params}`;
  };
  return (
    <section aria-label="Daily briefing" className="border border-zinc-800 bg-[#111418]">
      <div className="flex items-start justify-between gap-4 border-b border-zinc-800 p-5">
        <div>
          <h3 className="font-mono text-sm uppercase tracking-widest text-zinc-100">Daily briefing</h3>
          <p className="mt-1 font-mono text-[10px] text-zinc-400">
            {digest ? `${digest.day} (UTC) · against the day before` : "Yesterday against the day before"}
          </p>
        </div>
        {digest ? <SignalBadge signal={digest.groups.length ? "danger" : "success"}>{digest.groups.length ? plural(digest.totalGroups, "problem") : "Clear"}</SignalBadge> : null}
      </div>
      {digest?.summary ? <Headlines summary={digest.summary} /> : null}
      {digest === undefined ? (
        <p className="px-5 py-4 font-mono text-xs text-zinc-400">Loading yesterday&apos;s briefing…</p>
      ) : digest === null ? (
        <p className="px-5 py-4 font-mono text-xs text-zinc-400">The briefing is unavailable right now.</p>
      ) : digest.groups.length === 0 ? (
        <p className="px-5 py-4 font-mono text-xs text-zinc-400">No open failures yesterday.</p>
      ) : (
        <ol className="divide-y divide-zinc-800">
          {digest.groups.map((group) => (
            <li key={group.id} className="px-5 py-4">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <Link href={href(group.id)} className="font-mono text-xs text-zinc-100 hover:underline">
                  {[group.tool, group.errorType].filter(Boolean).join(" · ") || "Error"}
                </Link>
                <span className="font-mono text-[11px] text-zinc-400">
                  {group.users ? `${plural(group.users, "user")} hit · ` : ""}{plural(group.count, "error")}
                </span>
                <span className={`font-mono text-[10px] uppercase tracking-widest ${group.change === "new" || group.change === "up" ? "text-[#f4d44d]" : "text-zinc-500"}`}
                  title={group.change === "new" ? "Failed no run the day before" : `${plural(group.previousCount, "error")} the day before`}>
                  {CHANGE_LABEL[group.change]}{group.change === "up" || group.change === "down" ? ` from ${group.previousCount.toLocaleString("en-US")}` : ""}
                </span>
              </div>
              <p className="mt-1 truncate font-mono text-[11px] text-zinc-500">{group.message || "No message recorded"}</p>
              {group.fix ? (
                <p className="mt-2 text-sm text-zinc-200" title={group.fix.cause}>
                  <span className="mr-2 font-mono text-[10px] uppercase tracking-widest text-[#f4d44d]">Likely fix</span>{group.fix.fix}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {digest && digest.totalGroups > digest.groups.length ? (
        <Link href={href()} className="block border-t border-zinc-800 px-5 py-3 font-mono text-[11px] text-zinc-400 hover:text-zinc-100">
          All {digest.totalGroups} error groups from yesterday →
        </Link>
      ) : null}
    </section>
  );
}

/** Loads yesterday's failure digest for the project and shows it. */
export function YesterdayFailures({ projectId }: { projectId: string }) {
  const [digest, setDigest] = useState<DailyFailureDigest | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetch(`/api/projects/${encodeURIComponent(projectId)}/failures/yesterday`)
      .then((res) => (res.ok ? res.json() : null))
      .then((body: DailyFailureDigest | null) => { if (live) setDigest(body); })
      .catch(() => { if (live) setDigest(null); });
    return () => { live = false; };
  }, [projectId]);
  return <YesterdayFailuresView projectId={projectId} digest={digest} />;
}
