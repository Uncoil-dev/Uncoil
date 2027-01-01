"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";
import { hubWindowStart } from "@/lib/hub-summary";
import { homeTracingHref } from "@/lib/tracing-href";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import type { AgentVersions } from "@/lib/tinybird";
import { costText, relativeTime } from "@/components/dashboard/tracing/format";
import { UnpricedNote } from "../costs/unpriced-note";
import { SetupBrokeNotice } from "../setup-broke-notice";
import { FailOpenAlert } from "../fail-open-alert";
import { HelpUsCard } from "./help-us-card";
import { limitFeed } from "./feed-limit";
import { buildFeed, calmLine, failingGroups, FEED_DAYS, feedSince, groupFilters, groupName, hoursFromBuckets, isFirstVisit, type FeedGroup, type FeedItem } from "./home-feed";
import { DayChart, LatestRuns, versionPins, type LatestRun } from "./day-chart";
import { buildTiles, feedTag, latestVersions, topFailures, type DayStats, type Previous } from "./home-strip";

type Day = { stats: DayStats; histogram: { buckets: { bucket: string; traces: number; errors: number }[] }; rows: LatestRun[] };
type Money = { previous: Previous; models: { key: string; costUsd: number; unknownCostSteps?: number }[] };
type Loaded = { groups: FeedGroup[]; openCapped: boolean; versions: AgentVersions[]; day: Day; money: Money | null; windowStart: number };

const seenKey = (projectId: string) => `uncoil.home.seen.${projectId}`;
const noSubscribe = () => () => {};
// Text greys stay at or above 4.5:1 on the panel colour.
const dim = "text-[#9BA3AF]";
const panel = "border border-[#1F242C] bg-[#0E1115] min-w-0";
const head = "flex items-center justify-between gap-3 border-b border-[#1F242C] px-3 py-2";
const headLink = `font-mono text-[11px] ${dim} hover:text-[#E6E9EE] focus-visible:text-[#E6E9EE] focus-visible:outline-none`;
const rowLink = "font-mono text-[11px] text-[#E6E9EE] underline decoration-[#E6E9EE]/40 underline-offset-[3px] hover:decoration-[#F4D44D] focus-visible:decoration-[#F4D44D] focus-visible:outline-none";

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

/** Project home: the day's numbers, the one thing to fix first, what changed since the last visit, and where to go next. */
export function ProjectHome({ projectId }: { projectId: string }) {
  const project = useQuery(api.projects.getProject, { projectId: projectId as Id<"projects"> });
  const alerts = useQuery(api.alerts.listByProject, { projectId: projectId as Id<"projects"> });
  const firing = useQuery(api.alertRules.firing, { projectId: projectId as Id<"projects"> });
  // The stored visit only changes when this page records one (Mark all seen, or leaving), so it is read on render;
  // the server has none and shows the loading state.
  const stored = useSyncExternalStore(noSubscribe, () => readLocalStorage(seenKey(projectId)), () => undefined);
  const [openedAt] = useState(() => Date.now());
  const since = stored === undefined ? null : feedSince(stored, openedAt);
  const firstVisit = isFirstVisit(stored ?? null);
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
        const [errors, versions, day, costs] = await Promise.all([
          getJson<{ errorGroups?: { groups: FeedGroup[] } }>(`${base}/traces?${week}&errors=1&showResolved=1&pageSize=1`),
          getJson<{ agents: AgentVersions[] }>(`${base}/traces/versions?${week}`).catch(() => ({ agents: [] })),
          getJson<{ stats: DayStats; histogram: Day["histogram"]; rows?: LatestRun[] }>(`${base}/traces?from=${windowStart}&to=${to}&pageSize=10`),
          // Spend by model and the day before only add context, so Home still shows without them.
          getJson<{ previous: Previous; groups: { model?: Money["models"] } }>(`${base}/costs?from=${windowStart}&to=${to}`).catch(() => null),
        ]);
        if (cancelled) return;
        const listed = errors.errorGroups?.groups ?? [];
        setData({ groups: failingGroups(listed), openCapped: listed.length >= 20, versions: versions.agents, windowStart,
          day: { stats: day.stats, histogram: day.histogram, rows: day.rows ?? [] },
          money: costs ? { previous: costs.previous, models: costs.groups.model ?? [] } : null });
        setFailed(false);
        setNow(Date.now());
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [projectId, attempt, liveTick]);

  const items = useMemo(() => (data && since !== null && firing
    ? buildFeed({ projectId, since, groups: data.groups, versions: data.versions, alerts: alerts ?? [], firing, firstVisit })
    : null), [data, since, alerts, firing, projectId, firstVisit]);
  const markSeen = () => { writeLocalStorage(seenKey(projectId), String(Date.now())); setNow(Date.now()); };
  const first = items?.find((item) => item.tone === "bad" || item.tone === "warn") ?? null;
  const rest = items?.filter((item) => item !== first) ?? null;
  const openProblems = data?.groups.filter((g) => !g.resolved).length ?? 0;
  const openCapped = data?.openCapped ?? false;
  const tiles = data ? buildTiles({
    projectId, stats: data.day.stats, previous: data.money?.previous ?? null,
    openProblems,
    openCapped,
    newProblems: items?.filter((item) => item.id.startsWith("new:")).length ?? 0,
    firstVisit,
    lastRun: data.day.rows[0] ? relativeTime(data.day.rows[0].startedAt, now) : "never",
  }) : null;

  return (
    <div className="w-full text-[#E6E9EE]" data-testid="project-home">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#1F242C] px-4 py-2.5">
        <h1 className="font-pixel text-xl tracking-[-0.02em]">Home</h1>
        <p className={`mr-auto min-w-0 truncate font-mono text-[11px] ${dim}`}>
          {project?.name ?? " "}{since === null ? "" : firstVisit ? " · first visit · last 24 hours vs the day before" : ` · last here ${relativeTime(new Date(since).toISOString(), now)} · last 24 hours vs the day before`}
        </p>
        <button type="button" onClick={markSeen} disabled={!items?.some((item) => !item.id.startsWith("rule:"))}
          className="h-8 max-sm:h-10 border border-[#262C35] bg-[#0E1115] px-2.5 font-mono text-[11px] text-[#C9CED6] hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none disabled:opacity-40">
          Mark all seen
        </button>
      </header>

      <div className="grid gap-3 p-4">
        <SetupBrokeNotice projectId={projectId} />
        <UnpricedNote projectId={projectId} unknownSteps={data?.day.stats.unknownCostSteps} />
        <FailOpenAlert projectId={projectId} />
        <HelpUsCard hasTrace={Boolean(project?.apiKeyLastUsedAt || data?.day.stats.traces)} />

        {failed && !data ? null : <nav aria-label="Today's numbers" className="grid grid-cols-2 border border-[#1F242C] bg-[#0E1115] sm:grid-cols-3 xl:grid-cols-6">
          {(tiles ?? Array.from({ length: 6 }, () => null)).map((tile, i) => tile ? (
            <Link key={tile.label} href={tile.href} className="group border-b border-r border-[#1F242C] px-3 py-2.5 hover:bg-[#13171C] focus-visible:bg-[#13171C] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D]">
              <span className={`block font-mono text-[11px] ${dim}`}>{tile.label} <span aria-hidden>↗</span> {tile.page}</span>
              <span className={`mt-0.5 block font-mono text-[19px] ${tile.bad ? "text-[#FF6B5E]" : ""}`}>{tile.value}</span>
              <span className={`block truncate font-mono text-[11px] ${dim}`}>{tile.note}</span>
            </Link>
          ) : <div key={i} className="h-[74px] animate-pulse border-b border-r border-[#1F242C] bg-[#111418]" aria-hidden />)}
        </nav>}

        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid min-w-0 gap-3">
            <FirstThing item={first} calm={calmLine(projectId, openProblems, openCapped)} loading={!items && !failed} failed={failed && !data} retry={() => setAttempt((n) => n + 1)} hasRuns={Boolean(data?.day.stats.traces || project?.apiKeyLastUsedAt)} projectId={projectId} />
            {data ? (
              <RailPanel title="Runs, last 24 hours" href={homeTracingHref(projectId, 1)} page="Tracing">
                <DayChart hours={hoursFromBuckets(data.day.histogram.buckets, data.windowStart)} windowStart={data.windowStart} since={firstVisit ? null : since}
                  pins={versionPins(data.versions, data.windowStart, now)} base={`/dashboard/${projectId}`} />
              </RailPanel>
            ) : null}
            <section className={panel} aria-labelledby="feed-title">
              <div className={head}>
                <h2 id="feed-title" className="text-[13px] font-medium">{firstVisit ? "What changed" : "Since you were here"} {rest?.length ? <span className={dim}>{rest.length}</span> : null}</h2>
                <span className={`hidden font-mono text-[11px] sm:inline ${dim}`}>problems first</span>
              </div>
              <Feed items={rest} failed={failed && !data} retry={() => setAttempt((n) => n + 1)} now={now} projectId={projectId} firstVisit={firstVisit} />
            </section>
            {data ? (
              <RailPanel title="Latest runs" href={homeTracingHref(projectId, 1)} page="All runs">
                <LatestRuns rows={data.day.rows} projectId={projectId} now={now} />
              </RailPanel>
            ) : null}
          </div>
          <Rail data={data} failed={failed && !data} projectId={projectId} />
        </div>
      </div>
    </div>
  );
}

/** The single most important change, with its main action. A calm line when nothing needs attention. */
function FirstThing({ item, loading, failed, retry, hasRuns, calm, projectId }: { item: FeedItem | null; loading: boolean; failed: boolean; retry: () => void; hasRuns: boolean; calm: ReturnType<typeof calmLine>; projectId: string }) {
  if (failed) return <p className={`${panel} px-3 py-4 text-[13px] ${dim}`}>Could not load the numbers for this project. <button type="button" onClick={retry} className={rowLink}>Try again</button></p>;
  if (loading) return <div className="h-[92px] animate-pulse border border-[#1F242C] bg-[#111418]" aria-hidden />;
  const body: { title: string; detail: string; actions: { label: string; href: string }[] } = item ?? (hasRuns
    ? calm
    : { title: "Send your first run", detail: "Once a run arrives, this is where you see what broke, what it cost and what to fix first.", actions: [{ label: "Connect your agent", href: `/dashboard/${projectId}/quickstart` }] });
  return (
    <section className={panel} aria-labelledby="first-title">
      <div className={head}><h2 className="text-[13px] font-medium">{item ? "Do this first" : hasRuns ? calm.heading : "Start here"}</h2></div>
      <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-3 shadow-[inset_3px_0_0_#F4D44D]">
        <div className="min-w-0 flex-1 basis-[320px]">
          <h3 id="first-title" className="text-[15px] font-medium [overflow-wrap:anywhere]">{body.title}</h3>
          <p className={`mt-1 text-[12.5px] leading-relaxed [overflow-wrap:anywhere] ${dim}`}>{body.detail}</p>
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

function Feed({ items, failed, retry, now, projectId, firstVisit }: { items: FeedItem[] | null; failed: boolean; retry: () => void; now: number; projectId: string; firstVisit: boolean }) {
  if (failed) {
    return <p className={`px-3 py-6 text-[13px] ${dim}`}>Could not load what changed. <button type="button" onClick={retry} className={`${rowLink} inline-flex min-h-10 items-center`}>Try again</button></p>;
  }
  if (!items) return <div className="grid gap-2 p-3" aria-busy>{[0, 1, 2].map((i) => <div key={i} className="h-8 animate-pulse bg-[#111418]" />)}</div>;
  if (!items.length) return <p className={`px-3 py-5 text-[13px] ${dim}`}>{firstVisit ? "Nothing else to show yet." : "Nothing else changed since you were last here."}</p>;
  const { shown, hidden } = limitFeed(items);
  return (
    <>
    <ol>
      {shown.map((item) => (
        <li key={item.id} className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-baseline gap-x-3 border-t border-[#161A20] px-3 py-2 first:border-t-0 sm:grid-cols-[52px_minmax(0,1fr)_44px_auto]">
          <span className={`font-mono text-[10.5px] tracking-[0.08em] ${item.tone === "bad" ? "text-[#FF6B5E]" : dim}`}>{feedTag(item)}</span>
          <p className="min-w-0 text-[13px]"><span>{item.title.replace(/^[^:]+: /, "")}</span> <span className={dim}>· {item.detail}</span></p>
          <span className={`hidden text-right font-mono text-[11px] sm:block ${dim}`} title={new Date(item.at).toLocaleString()}>{relativeTime(new Date(item.at).toISOString(), now)}</span>
          <span className="text-right">{item.actions[0] ? <Link href={item.actions[0].href} className={rowLink}>{item.actions[0].label}</Link> : null}</span>
        </li>
      ))}
    </ol>
    {hidden ? <p className={`border-t border-[#161A20] px-3 py-2.5 font-mono text-[11px] ${dim}`}>{hidden.toLocaleString()} more not shown. <Link href={homeTracingHref(projectId, 1)} className={rowLink}>Open Tracing</Link> to see every run.</p> : null}
    </>
  );
}

function RailPanel({ title, href, page, children }: { title: string; href: string; page: string; children: ReactNode }) {
  return (
    <section className={panel} aria-label={title}>
      <div className={head}><h2 className="text-[13px] font-medium">{title}</h2><Link href={href} className={headLink}>{page} <span aria-hidden>↗</span></Link></div>
      {children}
    </section>
  );
}

function Rail({ data, failed, projectId }: { data: Loaded | null; failed: boolean; projectId: string }) {
  const base = `/dashboard/${projectId}`;
  const failures = data ? topFailures(data.groups) : [];
  const models = (data?.money?.models ?? []).filter((m) => m.costUsd > 0 || m.unknownCostSteps).slice(0, 3);
  const top = models[0]?.costUsd ?? 0;
  const agents = data ? latestVersions(data.versions).slice(0, 4) : [];
  const empty = <p className={`px-3 py-3 text-[12.5px] ${dim}`}>{data ? "Nothing yet." : failed ? "Could not load." : "Loading…"}</p>;
  return (
    <div className="grid min-w-0 gap-3">
      <RailPanel title={`Top failures, ${FEED_DAYS} days`} href={homeTracingHref(projectId, FEED_DAYS, { panel: "errors" })} page="Tracing">
        {failures.length ? <ul>{failures.map((g) => (
          <li key={g.id} className="border-t border-[#161A20] first:border-t-0">
            <Link href={homeTracingHref(projectId, FEED_DAYS, groupFilters(g))} className="flex justify-between gap-3 px-3 py-2 text-[12.5px] hover:bg-[#13171C] focus-visible:bg-[#13171C] focus-visible:outline-none">
              <span className="min-w-0 truncate">{groupName(g)}</span><span className="font-mono text-[#FF6B5E]">{g.traces.toLocaleString()}</span>
            </Link>
          </li>))}</ul> : empty}
      </RailPanel>
      <RailPanel title="Where the money went, 24h" href={`${base}/costs?range=24h`} page="Costs">
        {models.length ? <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 px-3 py-2.5 font-mono text-[11.5px]">
          {models.map((m) => [
            <span key={`${m.key}-n`} className="max-w-[140px] truncate">{m.key}</span>,
            <span key={`${m.key}-b`} className="h-[5px] bg-[#262C35]" aria-hidden><span className="block h-full bg-[#9BA3AF]" style={{ width: `${top ? Math.max(2, (m.costUsd / top) * 100) : 0}%` }} /></span>,
            <span key={`${m.key}-v`} className="text-right">{costText(m.costUsd, m.unknownCostSteps)}</span>,
          ])}
        </div> : empty}
      </RailPanel>
      <RailPanel title="Agents" href={`${base}/prompts`} page="Prompts">
        {agents.length ? <ul>{agents.map((a) => (
          <li key={a.agent} className="border-t border-[#161A20] first:border-t-0">
            <Link href={homeTracingHref(projectId, FEED_DAYS, { traceName: a.agent, version: a.id })} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 px-3 py-2 text-[12.5px] hover:bg-[#13171C] focus-visible:bg-[#13171C] focus-visible:outline-none">
              <span className="min-w-0 truncate">{a.agent} <span className={dim}>v{a.number}</span></span>
              <span className="font-mono" title="Runs that succeeded">{Math.round(a.successRate * 100)}%</span>
              <span className="font-mono" title="Cost per run">{costText(a.avgCostUsd, a.unknownCostSteps)}</span>
            </Link>
          </li>))}</ul> : data?.day.stats.traces ? <p className={`px-3 py-3 text-[12.5px] ${dim}`}>Agents that use a system prompt are listed here.</p> : empty}
      </RailPanel>
    </div>
  );
}
