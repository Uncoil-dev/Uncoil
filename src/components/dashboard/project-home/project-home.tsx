"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";
import { hubWindowStart } from "@/lib/hub-summary";
import { tracingHref } from "@/lib/tracing-href";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import type { AgentVersions } from "@/lib/tinybird";
import { formatCost, formatDuration, relativeTime } from "@/components/dashboard/tracing/format";
import { HourStrip } from "../hub/your-projects";
import { SetupBrokeNotice } from "../setup-broke-notice";
import { FailOpenAlert } from "../fail-open-alert";
import { HelpUsCard } from "./help-us-card";
import { limitFeed } from "./feed-limit";
import { buildFeed, FEED_DAYS, feedSince, hoursFromBuckets, isFirstVisit, type FeedGroup, type FeedItem, type FeedTone } from "./home-feed";

type Stats = { traces: number; errors: number; recovered?: number; totalCostUsd: number; p95DurationMs: number; runningTraces: number };
type Day = { stats: Stats; histogram: { buckets: { bucket: string; traces: number; errors: number }[] }; lastRunAt: string | null };
type Loaded = { groups: FeedGroup[]; versions: AgentVersions[]; day: Day; windowStart: number };

const seenKey = (projectId: string) => `uncoil.home.seen.${projectId}`;
const noSubscribe = () => () => {};
const TONE_COLOR: Record<FeedTone, string> = { bad: "#FF6B6B", warn: "#F4D44D", good: "#5BE3A0", info: "#8AB4FF" };
const panel = "border border-[#1F242C] bg-[#0E1115] min-w-0";
const head = "flex items-center justify-between gap-3 border-b border-[#1F242C] px-3 py-2.5";

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** Project home: what changed since the viewer's last visit, with what is happening right now beside it. */
export function ProjectHome({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProject, { projectId: projectId as Id<"projects"> });
  const alerts = useQuery(api.alerts.listByProject, { projectId: projectId as Id<"projects"> });
  // The stored visit only changes when this page records one (Mark all seen, or leaving), so it is read on render;
  // the server has none and shows the loading state.
  const stored = useSyncExternalStore(noSubscribe, () => readLocalStorage(seenKey(projectId)), () => undefined);
  const [openedAt] = useState(() => Date.now());
  const since = stored === undefined ? null : feedSince(stored, openedAt);
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [liveTick, setLiveTick] = useState(0);
  useLiveRefresh(projectId, () => setLiveTick((n) => n + 1));

  // Leaving the page records this visit, so the next one starts from here. A stay under a second is not a visit
  // (it also keeps a development double mount from wiping the feed).
  useEffect(() => {
    const mountedAt = Date.now();
    const record = () => { if (Date.now() - mountedAt > 1000) writeLocalStorage(seenKey(projectId), String(Date.now())); };
    window.addEventListener("pagehide", record);
    return () => { window.removeEventListener("pagehide", record); record(); };
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const to = Date.now();
      const week = new URLSearchParams({ from: String(to - FEED_DAYS * 86_400_000), to: String(to) });
      const windowStart = hubWindowStart(to);
      const base = `/api/projects/${encodeURIComponent(projectId)}`;
      try {
        const [errors, versions, day] = await Promise.all([
          getJson<{ errorGroups?: { groups: FeedGroup[] } }>(`${base}/traces?${week}&errors=1&showResolved=1&pageSize=1`),
          getJson<{ agents: AgentVersions[] }>(`${base}/traces/versions?${week}`).catch(() => ({ agents: [] })),
          getJson<{ stats: Stats; histogram: Day["histogram"]; rows?: { startedAt?: string }[] }>(`${base}/traces?from=${windowStart}&to=${to}&pageSize=10`),
        ]);
        if (cancelled) return;
        setData({ groups: errors.errorGroups?.groups ?? [], versions: versions.agents, windowStart,
          day: { stats: day.stats, histogram: day.histogram, lastRunAt: day.rows?.[0]?.startedAt ?? null } });
        setFailed(false);
        setNow(Date.now());
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [projectId, attempt, liveTick]);

  const items = useMemo(() => (data && since !== null
    ? buildFeed({ projectId, since, groups: data.groups, versions: data.versions, alerts: alerts ?? [], firstVisit: isFirstVisit(stored ?? null) })
    : null), [data, since, alerts, projectId, stored]);
  const markSeen = () => { writeLocalStorage(seenKey(projectId), String(Date.now())); setNow(Date.now()); };

  return (
    <div className="w-full text-[#E6E9EE]" data-testid="project-home">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#1F242C] px-4 py-2.5">
        <h1 className="font-pixel text-xl tracking-[-0.02em]">Home</h1>
        <p className="mr-auto min-w-0 truncate font-mono text-[11px] text-[#6B7380]">
          {project?.name ?? " "}{since === null ? "" : isFirstVisit(stored ?? null) ? " · first visit, showing the last 24 hours" : ` · since you were last here, ${relativeTime(new Date(since).toISOString(), now)}`}
        </p>
        <button type="button" onClick={markSeen} disabled={!items?.length}
          className="h-8 max-sm:h-10 border border-[#262C35] bg-[#0E1115] px-2.5 font-mono text-[11px] text-[#C9CED6] hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none disabled:opacity-40">
          Mark all seen
        </button>
      </header>

      <div className="grid gap-3 p-4">
        <SetupBrokeNotice projectId={projectId} />
        <FailOpenAlert projectId={projectId} />
        <HelpUsCard hasTrace={Boolean(project?.apiKeyLastUsedAt || data?.day.stats.traces)} />
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_330px]">
          <section className={panel} aria-labelledby="feed-title">
            <div className={head}>
              <h2 id="feed-title" className="text-[13px] font-medium">What happened while you were away {items?.length ? <span className="text-[#6B7380]">{items.length}</span> : null}</h2>
              <span className="hidden font-mono text-[11px] text-[#6B7380] sm:inline">problems first, then newest</span>
            </div>
            <Feed items={items} failed={failed && !data} retry={() => setAttempt((n) => n + 1)} now={now} day={data?.day} tracing={tracingHref(projectId, 1)} />
          </section>
          <Rail day={data?.day} windowStart={data?.windowStart} projectId={projectId} now={now} />
        </div>
      </div>
    </div>
  );
}

function Feed({ items, failed, retry, now, day, tracing }: { items: FeedItem[] | null; failed: boolean; retry: () => void; now: number; day?: Day; tracing: string }) {
  if (failed) {
    return <p className="px-4 py-8 text-[13px] text-[#8B93A1]">Could not load what changed. <button type="button" onClick={retry} className="inline-flex min-h-10 items-center text-[#8AB4FF] hover:underline">Try again</button></p>;
  }
  if (!items) return <div className="grid gap-2 p-4" aria-busy>{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse bg-[#111418]" />)}</div>;
  if (!items.length) {
    const runs = day?.stats.traces ?? 0;
    return (
      <div className="px-4 py-10 text-[13px] text-[#8B93A1]">
        <p><span className="mr-2 text-[#5BE3A0]">●</span>Nothing new since you were last here.</p>
        <p className="mt-1">{runs ? `${runs.toLocaleString()} runs in the last 24 hours, no new problems, prompt changes or alerts.` : "No runs in the last 24 hours."} <Link href={tracing} className="text-[#8AB4FF] hover:underline">Open Tracing</Link></p>
      </div>
    );
  }
  const { shown, hidden } = limitFeed(items);
  return (
    <>
    <ol>
      {shown.map((item) => (
        <li key={item.id} className="grid grid-cols-[56px_10px_minmax(0,1fr)] gap-3 border-b border-[#161A20] px-3 py-3.5 last:border-b-0 sm:grid-cols-[72px_10px_minmax(0,1fr)]">
          <span className="pt-0.5 font-mono text-[11px] text-[#6B7380]" title={new Date(item.at).toLocaleString()}>{relativeTime(new Date(item.at).toISOString(), now)}</span>
          <span className="mt-[5px] size-2.5" style={{ background: TONE_COLOR[item.tone] }} aria-hidden />
          <div className="min-w-0">
            <h3 className="text-[14px] font-medium">{item.title}</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#8B93A1]">{item.detail}</p>
            {item.actions.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {item.actions.map((a) => (
                  <Link key={a.href} href={a.href} className="border border-[#262C35] px-2 py-1 max-sm:inline-flex max-sm:min-h-10 max-sm:items-center font-mono text-[11px] text-[#C9CED6] hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none">{a.label} →</Link>
                ))}
              </div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
    {hidden ? <p className="border-t border-[#161A20] px-4 py-3 font-mono text-[11px] text-[#8B93A1]">{hidden.toLocaleString()} more items not shown. <Link href={tracing} className="text-[#8AB4FF] hover:underline">Open Tracing</Link> to see every run.</p> : null}
    </>
  );
}

function Rail({ day, windowStart, projectId, now }: { day?: Day; windowStart?: number; projectId: string; now: number }) {
  const s = day?.stats;
  const rows: [string, string, boolean?][] = [
    ["Running now", s ? `${s.runningTraces} run${s.runningTraces === 1 ? "" : "s"}` : "…"],
    ["Last run", day ? (day.lastRunAt ? relativeTime(day.lastRunAt, now) : "None yet") : "…"],
    ["Runs, last 24h", s ? s.traces.toLocaleString() : "…"],
    ["Failed, last 24h", s ? s.errors.toLocaleString() : "…", Boolean(s?.errors)],
    ["Finished with errors, last 24h", s ? (s.recovered ?? 0).toLocaleString() : "…", Boolean(s?.recovered)],
    ["Spend, last 24h", s ? formatCost(s.totalCostUsd) : "…"],
    ["Slowest 5% over", s?.traces ? formatDuration(s.p95DurationMs) : "–"],
  ];
  return (
    <div className="grid gap-3">
      <section className={panel} aria-label="Right now">
        <div className={head}><h2 className="text-[13px] font-medium">Right now</h2><span className="font-mono text-[11px] text-[#5BE3A0]">● live</span></div>
        <dl>
          {rows.map(([label, value, bad]) => (
            <div key={label} className="flex justify-between gap-3 border-b border-[#161A20] px-3 py-2 text-[12.5px] last:border-b-0">
              <dt className="text-[#8B93A1]">{label}</dt><dd className={`shrink-0 font-mono ${bad ? "text-[#FF8A8A]" : ""}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className={panel} aria-label="Last 24 hours">
        <div className={head}><h2 className="text-[13px] font-medium">Last 24 hours</h2><span className="font-mono text-[11px] text-[#6B7380]">one square per hour</span></div>
        <div className="p-3">
          {day && windowStart !== undefined
            ? <HourStrip hours={hoursFromBuckets(day.histogram.buckets, windowStart)} base={`/dashboard/${projectId}`} />
            : <div className="h-[14px] animate-pulse bg-[#111418]" aria-hidden />}
        </div>
      </section>
    </div>
  );
}
