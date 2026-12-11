"use client";

import Link from "next/link";
import { formatCost, formatDuration, relativeTime } from "@/components/dashboard/tracing/format";
import type { HomeBucket, HomeGroup, HomeStats, Verdict } from "./home-summary";

export type HomeData = { stats: HomeStats; histogram: { bucketSeconds: number; buckets: HomeBucket[] }; errorGroups: { groups: HomeGroup[]; total: number } | null; range: { from: number; to: number } };
export type TracingLink = (filters?: Record<string, string>) => string;

export const panel = "border border-[#262C35] bg-[#0E1115]";
export const label = "font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B93A1]";
export const button = "inline-flex h-8 items-center border px-3 font-mono text-[10px] uppercase tracking-[0.14em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]";
export const primary = `${button} border-[#F4D44D] bg-[#F4D44D] text-[#0B0D10] shadow-[3px_3px_0_#000] hover:bg-[#fff4b5]`;
export const secondary = `${button} border-[#262C35] hover:border-[#F4D44D]`;

/** Runs per time bucket as pixel-stepped bars; the failed share of each bar sits at its foot in red. */
export function RunStrip({ bars, bucketSeconds, days }: { bars: HomeBucket[]; bucketSeconds: number; days: number }) {
  const max = Math.max(1, ...bars.map((b) => b.traces));
  const step = (n: number) => (n <= 0 ? 0 : Math.max(4, Math.round((n / max) * 15) * 4));
  const size = bucketSeconds >= 86_400 ? "day" : bucketSeconds >= 3600 ? `${bucketSeconds / 3600} hours` : `${bucketSeconds / 60} minutes`;
  return (
    <div className="mt-5 border-t border-[#1F242C] pt-4">
      <div className={`${label} flex justify-between`}>
        <span>Runs per {size === "1 hours" ? "hour" : size}, {days === 1 ? "last 24 hours" : `last ${days} days`}</span>
        <span><span className="text-[#FF6B6B]">■</span> failed <span className="ml-2 text-[#3A424E]">■</span> finished</span>
      </div>
      <div className="mt-3 flex h-[64px] items-end gap-px" role="img" aria-label={`${bars.reduce((s, b) => s + b.traces, 0)} runs, ${bars.reduce((s, b) => s + b.errors, 0)} failed`}>
        {bars.map((b) => {
          const total = step(b.traces);
          const bad = b.errors ? Math.min(total, Math.max(4, step(b.errors))) : 0;
          return (
            <div key={b.bucket} className="flex flex-1 flex-col justify-end" title={`${b.bucket.slice(0, 16).replace("T", " ")} UTC · ${b.traces} runs${b.errors ? ` · ${b.errors} failed` : ""}`}>
              <div style={{ height: total - bad }} className="bg-[#3A424E]" />
              <div style={{ height: bad }} className="bg-[#FF6B6B]" />
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Spark({ values: raw, color }: { values: number[]; color: string }) {
  // Average neighbouring buckets down to at most 24 points so the line shows the trend, not every bucket.
  const size = Math.max(1, Math.ceil(raw.length / 24));
  const values = Array.from({ length: Math.ceil(raw.length / size) }, (_, i) => raw.slice(i * size, i * size + size).reduce((a, b) => a + b, 0) / size);
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const max = Math.max(...values), min = Math.min(...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 84},${24 - ((v - min) / (max - min || 1)) * 22}`).join(" ");
  return <svg width="84" height="26" aria-hidden className="hidden shrink-0 sm:block"><polyline fill="none" stroke={color} strokeWidth="1.5" points={points} /></svg>;
}

export function Vitals({ data, bars, days, tracing }: { data: HomeData | null; bars: HomeBucket[]; days: number; tracing: TracingLink }) {
  const s = data?.stats;
  const items = [
    { name: "Runs", value: s ? s.traces.toLocaleString() : "…", note: s?.runningTraces ? `${s.runningTraces} running now` : `last ${days === 1 ? "24 hours" : `${days} days`}`, series: bars.map((b) => b.traces), color: "#8B93A1", href: tracing() },
    { name: "Failed", value: s ? percentText(s.errors, s.traces) : "…", note: s ? `${s.errors.toLocaleString()} runs` : "", series: bars.map((b) => (b.traces ? b.errors / b.traces : 0)), color: "#FF6B6B", href: tracing({ status: "error" }) },
    { name: "Spend", value: s ? formatCost(s.totalCostUsd) : "…", note: s && s.traces ? `${formatCost(s.totalCostUsd / s.traces)} per run` : "", series: bars.map((b) => b.costUsd), color: "#F4D44D", href: tracing({ sort: "cost", dir: "desc" }) },
    { name: "Slowest 5%", value: s && s.p95DurationMs ? formatDuration(s.p95DurationMs) : "—", note: "take longer than this", series: bars.map((b) => b.p95DurationMs ?? 0), color: "#8B93A1", href: tracing({ sort: "latency", dir: "desc" }) },
  ];
  return (
    <div className={`${panel} grid grid-cols-2 lg:grid-cols-4`}>
      {items.map((item, i) => (
        <Link key={item.name} href={item.href} className={`group block p-4 transition-colors hover:bg-[#111418] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4D44D] ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""} border-[#1F242C]`}>
          <p className={label}>{item.name}</p>
          <div className="mt-2 flex items-end justify-between gap-2">
            <span className="font-mono text-[22px]">{item.value}</span>
            <Spark values={item.series} color={item.color} />
          </div>
          <p className="mt-1 font-mono text-[10.5px] text-[#6B7380]">{item.note}</p>
        </Link>
      ))}
    </div>
  );
}

export function WhatBroke({ groups, total, now, loaded, tracing }: { groups: HomeGroup[]; total: number; now: number; loaded: boolean; tracing: TracingLink }) {
  return (
    <section aria-label="What broke" className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#1F242C] px-4 py-3">
        <h2 className="font-pixel text-xl tracking-[-0.04em]">What broke</h2>
        {total > 0 ? <Link href={tracing({ status: "error" })} className="font-mono text-[11px] text-[#8B93A1] hover:text-[#E6E9EE]">{total} error {total === 1 ? "group" : "groups"} · open in Tracing →</Link> : null}
      </div>
      {groups.length ? (
        <ul>
          <li aria-hidden className="hidden grid-cols-[1fr_56px_64px_80px] gap-x-4 border-b border-[#1F242C] px-4 py-2 font-mono text-[9.5px] uppercase tracking-[0.12em] text-[#6B7380] sm:grid">
            <span>Error</span><span className="text-right">Runs</span><span className="text-right">Users</span><span className="text-right">Last seen</span>
          </li>
          {groups.slice(0, 5).map((g) => (
            <li key={g.id} className="border-b border-[#161A20] last:border-b-0">
              <Link href={tracing({ errorGroup: g.id })} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-4 py-3 hover:bg-[#111418] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F4D44D] sm:grid-cols-[1fr_56px_64px_80px]">
                <span className="min-w-0"><span className="block font-mono text-[11px] text-[#8AB4FF]">{g.tool}</span><span className="mt-0.5 block truncate text-[13px]">{g.errorType ? `${g.errorType}: ` : ""}{g.message}</span></span>
                <span className="text-right font-mono text-[12px] text-[#FF8A8A]" title="Runs">{g.traces}</span>
                <span className="hidden text-right font-mono text-[12px] sm:block" title="Users hit">{g.users || "—"}</span>
                <span className="hidden text-right font-mono text-[11px] text-[#8B93A1] sm:block">{relativeTime(g.lastSeen, now)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-6 font-mono text-[12px] text-[#8B93A1]">{loaded ? "Nothing broke in this window." : "Loading…"}</p>
      )}
    </section>
  );
}

export function MoneyWent({ models, costsHref }: { models: Array<{ modelId: string; totalCostUsd: number }>; costsHref: string }) {
  const top = [...models].filter((m) => m.totalCostUsd > 0).sort((a, b) => b.totalCostUsd - a.totalCostUsd).slice(0, 5);
  if (!top.length) return null;
  const max = top[0].totalCostUsd;
  return (
    <section aria-label="Where the money went" className={panel}>
      <div className="flex items-center justify-between border-b border-[#1F242C] px-4 py-3">
        <h2 className="font-pixel text-xl tracking-[-0.04em]">Where the money went</h2>
        <Link href={costsHref} className="font-mono text-[11px] text-[#8B93A1] hover:text-[#E6E9EE]">Costs →</Link>
      </div>
      <ul className="grid gap-2 p-4">
        {top.map((m) => (
          <li key={m.modelId} className="grid grid-cols-[minmax(6rem,14rem)_minmax(3rem,1fr)_4.5rem] items-center gap-3 font-mono text-[11.5px]">
            <span className="truncate">{m.modelId}</span>
            <span className="h-2.5 bg-[#161A20]"><span className="block h-full bg-[#F4D44D]" style={{ width: `${(m.totalCostUsd / max) * 100}%` }} /></span>
            <span className="text-right">{formatCost(m.totalCostUsd)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The verdict sentence, its next step and the run strip under it. */
export function VerdictPanel({ verdict, data, bars, days, now, failed, projectId, tracing, compact = false }: { verdict: Verdict | null; data: HomeData | null; bars: HomeBucket[]; days: number; now: number; failed: boolean; projectId: string; tracing: TracingLink; compact?: boolean }) {
  return (
    <section aria-label="How the agent is doing" className={`${panel} p-5 sm:p-6 ${verdict?.tone === "bad" ? "shadow-[inset_3px_0_0_#FF6B6B]" : ""}`}>
      {verdict ? (
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 max-w-4xl">
            <p className={`${label} ${verdict.tone === "bad" ? "!text-[#FF8A8A]" : verdict.tone === "ok" ? "!text-[#5BE3A0]" : ""}`}>
              {verdict.tone === "bad" ? "Needs you" : verdict.tone === "ok" ? "All good" : "Waiting for runs"}
            </p>
            <h2 className={`mt-3 font-pixel leading-[1.05] tracking-[-0.05em] ${compact ? "text-[24px]" : "text-[28px] sm:text-[34px]"}`}>{verdict.headline}</h2>
            <p className="mt-3 break-words text-[14px] leading-6 text-[#B5BCC8]">{verdict.detail}</p>
            {verdict.group ? (
              <p className="mt-2 font-mono text-[11px] text-[#6B7380]">
                {verdict.group.users > 0 ? `${verdict.group.users} users hit · ` : ""}last seen {relativeTime(verdict.group.lastSeen, now)}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col lg:items-end">
            {verdict.group ? <Link href={tracing({ errorGroup: verdict.group.id })} className={primary}>Open the cause →</Link> : null}
            {verdict.tone === "bad" ? <Link href={tracing({ status: "error" })} className={secondary}>All failed runs</Link> : null}
            {verdict.tone === "empty" ? <Link href={`/dashboard/${projectId}/quickstart`} className={primary}>Send a first run →</Link> : null}
            {verdict.tone === "ok" ? <Link href={tracing()} className={secondary}>Open runs →</Link> : null}
          </div>
        </div>
      ) : (
        <div className="h-[92px] animate-pulse bg-[#111418]" aria-hidden />
      )}
      {failed && !data ? <p role="status" className="mt-3 font-mono text-[11px] text-[#FF8A8A]">Run data is not loading right now. It retries every 15 seconds.</p> : null}
      {compact || !data?.stats.traces ? null : <RunStrip bars={bars} bucketSeconds={data?.histogram.bucketSeconds ?? 3600} days={days} />}
    </section>
  );
}

export const percentText = (part: number, whole: number) => {
  const rate = whole ? (part / whole) * 100 : 0;
  return `${rate > 0 && rate < 10 ? rate.toFixed(1) : Math.round(rate)}%`;
};
