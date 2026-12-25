"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { costNote, costText } from "@/components/dashboard/tracing/format";
import { useRefreshedQuery } from "@/hooks/use-refreshed-query";
import { HUB_SORTS, sortHubProjects, type HubProjectSummary, type HubSort } from "@/lib/hub-summary";
import { YourProjects } from "./your-projects";
import { AccountPlanBar } from "./account-plan-bar";
import { FirstAcross, ShareBars, firstAcross } from "./hub-panels";

type HubProject = { _id: string; name: string };

const control = "h-8 border border-[#262C35] bg-[#0E1115] px-2.5 font-mono text-[11px] text-[#C9CED6] focus-visible:border-[#F4D44D] focus-visible:outline-none";

/** Every project in the workspace: totals for the last 24 hours, then one row per project with its hourly strip. */
export function HubPage({ projects }: { projects: HubProject[] }) {
  const projectIds = projects.map((project) => project._id);
  const { data: raw } = useRefreshedQuery(api.projects.getHubSummaries, {}, projectIds, projectIds);
  const alertList = useQuery(api.alerts.listNeedingAttention, projects.length ? {} : "skip");
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const search = useRef<HTMLInputElement>(null);
  const query = params.get("q") ?? "";
  const sort = (HUB_SORTS.find((s) => s.id === params.get("sort"))?.id ?? "active") as HubSort;

  const summaries = useMemo(() => raw && new Map<string, HubProjectSummary>(raw.map((s) => [s.projectId, s])), [raw]);
  const alerts = useMemo(() => {
    if (!alertList) return undefined;
    const counts = new Map<string, number>();
    for (const a of alertList) counts.set(a.projectId, (counts.get(a.projectId) ?? 0) + 1);
    return counts;
  }, [alertList]);
  const alertNotes = useMemo(() => {
    const notes = new Map<string, string>();
    for (const a of alertList ?? []) if (!notes.has(a.projectId)) notes.set(a.projectId, a.message);
    return notes;
  }, [alertList]);
  const shown = useMemo(() => sortHubProjects(projects, query, sort, summaries ?? new Map()), [projects, query, sort, summaries]);
  const total = (key: "runs24h" | "prevRuns24h" | "failed24h" | "cost24h" | "unknownCost24h" | "monthCost" | "monthUnknownCost" | "monthSpans") => raw?.reduce((sum, s) => sum + (s[key] ?? 0), 0);
  const quiet = raw?.filter((s) => s.runs24h === 0).length;
  const failing = raw?.filter((s) => s.failed24h > 0).length;
  const failed = total("failed24h");
  const [now] = useState(() => Date.now());
  const first = useMemo(() => (summaries && alertList ? firstAcross(projects, summaries, alertList, now) : null), [projects, summaries, alertList, now]);
  const monthSpans = total("monthSpans") ?? 0;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || target?.closest("input, textarea, [contenteditable=true]")) return;
      event.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setParam = (key: string, value: string, fallback: string) => {
    const next = new URLSearchParams(params.toString());
    if (value && value !== fallback) next.set(key, value); else next.delete(key);
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };

  return (
    <main className="w-full text-[#E6E9EE]" data-testid="projects-hub">
      <header className="flex flex-wrap items-center gap-2.5 border-b border-[#1F242C] px-4 py-2.5">
        <h1 className="font-pixel text-xl uppercase tracking-[-0.02em]">All projects</h1>
        <p className="mr-auto font-mono text-[11px] text-[#9BA3AF]">{projects.length} project{projects.length === 1 ? "" : "s"} · last 24 hours vs the day before</p>
        <input ref={search} type="search" value={query} onChange={(e) => setParam("q", e.target.value, "")} placeholder="Find a project…  /"
          aria-label="Find a project" className={`${control} w-full sm:w-64 placeholder:text-[#9BA3AF]`} />
        <select value={sort} onChange={(e) => setParam("sort", e.target.value, "active")} aria-label="Sort projects" className={control}>
          {HUB_SORTS.map((s) => <option key={s.id} value={s.id}>Sort: {s.name.toLowerCase()}</option>)}
        </select>
        <Link href="/onboarding/project" className="flex h-8 items-center bg-[#F4D44D] px-3 font-mono text-[11px] font-semibold text-[#0B0D10] hover:bg-[#fff4b5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F4D44D]">
          + New project
        </Link>
      </header>

      <div className="grid gap-3 p-4">
        <dl className="grid grid-cols-2 border border-[#1F242C] bg-[#0E1115] sm:grid-cols-3 lg:grid-cols-5 [&>div]:border-[#1F242C] [&>div]:px-3 [&>div]:py-2.5 lg:[&>div:not(:last-child)]:border-r" aria-label="Workspace totals">
          <Cell label="Runs, 24h" value={fmt(total("runs24h"), (n) => n.toLocaleString())} sub={raw ? `${total("prevRuns24h")?.toLocaleString()} the day before` : undefined} />
          <Cell label="Failed, 24h" value={fmt(failed, (n) => n.toLocaleString())} bad={Boolean(failed)} sub={failing ? `in ${failing} project${failing === 1 ? "" : "s"}` : undefined} />
          <Cell label="Spent, 24h" value={fmt(total("cost24h"), (n) => costText(n, total("unknownCost24h")))} title={costNote(total("unknownCost24h"))} sub={raw ? `${costText(total("monthCost"), total("monthUnknownCost"))} this month` : undefined} />
          <Cell label="Open alerts" value={alertList ? `${alertList.length}${alertList.length >= 8 ? "+" : ""}` : "…"} bad={Boolean(alertList?.length)} sub={alerts?.size ? `in ${alerts.size}${alertList && alertList.length >= 8 ? "+" : ""} project${alerts.size === 1 ? "" : "s"}` : undefined} />
          <Cell label="Quiet projects" value={fmt(quiet, String)} sub="no runs in 24h" />
        </dl>

        <FirstAcross first={first} loading={!summaries || !alertList} />

        {shown.length ? (
          <YourProjects projects={shown} summaries={summaries} alerts={alerts} alertNotes={alertNotes} />
        ) : (
          <p className="border border-[#1F242C] bg-[#0E1115] px-4 py-8 text-center text-[13px] text-[#9BA3AF]">
            No project name contains “{query}”. <button type="button" onClick={() => setParam("q", "", "")} className="text-[#E6E9EE] underline underline-offset-4">Clear search</button>
          </p>
        )}

        <p className="hidden flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-[#9BA3AF] lg:flex">
          <span>Each bar is one hour of the last 24, taller when busier.</span>
          <Key color="#6B7380" text="runs" />
          <Key color="#FF6B5E" text="failed" />
          <span>Click a bar to open that hour&apos;s runs.</span>
        </p>

        <div className="grid gap-3 lg:grid-cols-2">
          <ShareBars loading={!summaries} title="Spend by project, 24h" href={(id) => `/dashboard/${id}/costs?range=24h`}
            rows={projects.map((p) => { const s = summaries?.get(p._id); return { id: p._id, name: p.name, value: s?.cost24h ?? 0, label: costText(s?.cost24h, s?.unknownCost24h), show: Boolean(s?.unknownCost24h) }; })} />
          <ShareBars loading={!summaries} title="Spans this month by project" href={(id) => `/dashboard/${id}/billing`}
            rows={projects.map((p) => { const v = summaries?.get(p._id)?.monthSpans ?? 0; return { id: p._id, name: p.name, value: v, label: `${monthSpans ? Math.max(1, Math.round((100 * v) / monthSpans)) : 0}% of spans` }; })} />
        </div>

        <AccountPlanBar />
      </div>
    </main>
  );
}

const fmt = (value: number | undefined, format: (n: number) => string) => (value === undefined ? "…" : format(value));

function Cell({ label, value, sub, bad, title }: { label: string; value: string; sub?: string; bad?: boolean; title?: string }) {
  return (
    <div>
      <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#9BA3AF]">{label}</dt>
      <dd title={title} className={`mt-1.5 font-mono text-xl ${bad ? "text-[#FF6B5E]" : ""}`}>{value}</dd>
      <dd className="mt-0.5 font-mono text-[11px] text-[#9BA3AF]">{sub ?? " "}</dd>
    </div>
  );
}

function Key({ color, text }: { color: string; text: string }) {
  return <span className="flex items-center gap-1.5"><i className="inline-block size-[9px]" style={{ background: color }} aria-hidden />{text}</span>;
}
