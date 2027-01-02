"use client";

import { ChevronDown, Clock, PanelLeftOpen, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { useCountedUsage } from "@/hooks/use-counted-usage";
import { useProjectsOverview } from "@/hooks/use-projects-overview";
import { dashboardCache } from "@/lib/client-cache";
import { orderProjects, OVERVIEW_RANGES, parseProjectSort, parseRange, RANGE_BEFORE, RANGE_NAME, worstFailureOf, type OverviewRange, type ProjectNote, type ProjectSort, type SortDirection } from "@/lib/projects-overview";
import { CheckoutDone } from "./account-plan-bar";
import { MonthNumbers, RunsAndTotals } from "./overview-numbers";
import { ProjectList } from "./project-list";
import { WhatBroke } from "./what-broke";

type HubProject = { _id: string; name: string; ownerId: string | null };

const control = "flex h-8 items-center gap-2 border border-[#38404C] bg-[#0B0D10] px-[11px] text-[12.5px] font-medium text-[#C9CED6] hover:border-[#6B7380] focus-within:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none max-sm:h-10 max-sm:flex-1 max-sm:justify-center max-sm:text-[14px]";
const iconButton = "flex size-10 shrink-0 items-center justify-center text-[#9BA3AF] hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/55";
/** Notes need reads per project, so only this many projects get one. */
const MAX_NOTES = 10;

/** Fixes that worked and prompt changes, per project. They arrive after the numbers and a failed read only leaves its note out. */
function useProjectNotes(ids: string, range: OverviewRange | undefined) {
  const scope = useAuthIdentity();
  const [notes, setNotes] = useState<Map<string, ProjectNote>>(new Map());
  useEffect(() => {
    if (!ids || !range) return;
    const controller = new AbortController();
    void Promise.allSettled(ids.split(",").map(async (id) => [id, await dashboardCache.load<ProjectNote>(scope, `/api/projects/${id}/overview-note?range=${range}`, { maxAgeMs: 600_000, signal: controller.signal })] as const))
      .then((read) => { if (!controller.signal.aborted) setNotes(new Map(read.flatMap((item) => (item.status === "fulfilled" ? [item.value] : [])))); });
    return () => controller.abort();
  }, [ids, range, scope]);
  return notes;
}

/** Every project in the workspace: what broke, how much ran, then one row per project. */
export function HubPage({ projects }: { projects: HubProject[] }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const search = useRef<HTMLInputElement>(null);
  const viewer = useAuthIdentity()?.split(":")[0];
  // Kept here as well as in the address, which updates too late for someone who types fast.
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [finding, setFinding] = useState(Boolean(query));
  const picked = parseRange(params.get("range"));
  const { sort, direction } = parseProjectSort(params.get("sort"));

  const { data: overview, error, loading, revalidate } = useProjectsOverview(projects.map((project) => project._id), picked);
  const alertList = useQuery(api.alerts.listNeedingAttention, projects.length ? {} : "skip");
  const usage = useCountedUsage(useQuery(api.billing.getMyUsage, {}));
  // The plan and its spans are the viewer's own; another owner's projects count on that owner's plan.
  const ownUsage = usage && projects.every((project) => project.ownerId === viewer) ? usage : undefined;

  const names = useMemo(() => new Map(projects.map((project) => [project._id, project.name])), [projects]);
  const alerts = useMemo(() => {
    const newest = new Map<string, string>();
    for (const alert of alertList ?? []) if (!newest.has(alert.projectId)) newest.set(alert.projectId, alert.message);
    return newest;
  }, [alertList]);
  const calm = overview && projects.length <= MAX_NOTES ? overview.projects.filter((own) => own.runs && !alerts.has(own.projectId) && !worstFailureOf(own.projectId, overview.failures)).map((own) => own.projectId).join() : "";
  const notes = useProjectNotes(alertList ? calm : "", overview?.range);
  const { active, quiet } = useMemo(
    () => orderProjects(projects, new Map(overview?.projects.map((own) => [own.projectId, own])), query, sort, direction),
    [projects, overview, query, sort, direction],
  );
  const stopped = overview?.range === "24h" ? overview.projects.find((own) => !own.runs && (own.before?.runs ?? 0) >= 20) : undefined;
  const fixedIn = [...notes].find(([, note]) => note.fixed);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "/" || event.ctrlKey || event.metaKey || target?.closest("input, textarea, select, [contenteditable=true]")) return;
      event.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value); else next.delete(key);
    window.history.replaceState(null, "", next.size ? `${pathname}?${next}` : pathname);
  };
  const onSearch = (text: string) => { setQuery(text); setParam("q", text); };
  function onSort(next: ProjectSort, wanted?: SortDirection) {
    const usual = parseProjectSort(next).direction;
    const turn = wanted ?? (next === sort ? (direction === "desc" ? "asc" : "desc") : usual);
    setParam("sort", next === "failed" && turn === usual ? "" : `${turn === usual ? "" : "-"}${next}`);
  }

  const months = overview ? <MonthNumbers overview={overview} usage={ownUsage} /> : null;
  const range = overview?.range ?? picked ?? "24h";
  return (
    <main className="w-full font-sans text-[#E6E9EE]" data-testid="projects-hub">
      <header className="flex min-h-[51px] flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-[#1F242C] px-5 py-2 max-sm:px-4 max-[700px]:pt-2">
        <button type="button" data-page-menu aria-label="Open menu" onClick={() => window.dispatchEvent(new Event("uncoil:toggle-sidebar"))} className={`${iconButton} -ml-3 min-[701px]:hidden`}><PanelLeftOpen className="size-[18px]" aria-hidden /></button>
        <div className="mr-auto flex flex-wrap items-center gap-x-3 gap-y-1 max-[700px]:flex-col max-[700px]:items-start">
          <h1 className="flex items-center gap-2.5 font-pixel text-[22px] uppercase leading-none text-white before:h-[17px] before:w-[5px] before:bg-[#F4D44D]">All projects</h1>
          <p className="font-mono text-[12px] text-[#9BA3AF]">{!overview ? "" : overview.quietDay && !picked ? "no runs in the last 24 hours" : overview.totals.before ? `compared with ${RANGE_BEFORE[overview.range]}` : RANGE_NAME[overview.range].toLowerCase()}</p>
        </div>
        <button type="button" aria-label="Find a project" aria-expanded={finding} onClick={() => { if (finding) onSearch(""); setFinding(!finding); }} className={`${iconButton} -mr-3 sm:hidden`}><Search className="size-[18px]" aria-hidden /></button>
        <div className="flex flex-wrap gap-2.5 max-sm:w-full">
          <label className={`${control} w-[228px] cursor-text max-sm:w-full max-sm:flex-none max-sm:justify-start ${finding ? "" : "max-sm:hidden"}`}>
            <Search className="size-3.5 shrink-0 text-[#9BA3AF]" aria-hidden />
            <input ref={search} key={String(finding)} autoFocus={finding && !params.get("q")} type="search" value={query} onChange={(event) => onSearch(event.target.value)} placeholder="Find a project" aria-label="Find a project" className="min-w-0 flex-1 bg-transparent text-[13px] font-normal text-[#E6E9EE] outline-none placeholder:text-[#9BA3AF] max-sm:text-[16px]" />
            <kbd className="border border-[#262C35] px-[5px] font-mono text-[11px] leading-4 text-[#9BA3AF] max-sm:hidden" aria-hidden>/</kbd>
          </label>
          <label className={`${control} relative !p-0`}>
            <Clock className="pointer-events-none absolute left-[11px] size-3.5" aria-hidden />
            <select value={range} onChange={(event) => setParam("range", event.target.value)} aria-label="Time" className="h-full cursor-pointer appearance-none bg-[#0B0D10] pl-[33px] pr-[31px] outline-none max-sm:w-full max-sm:pl-7 max-sm:pr-6 max-sm:text-center">
              {OVERVIEW_RANGES.map((item) => <option key={item} value={item}>{RANGE_NAME[item]}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-[11px] size-3.5" aria-hidden />
          </label>
          <Link href="/onboarding/project" className={control}><Plus className="size-3.5" aria-hidden />New project</Link>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 px-5 pb-24 pt-4 max-sm:px-4 max-sm:pt-3" aria-busy={loading}>
        {usage && params.get("checkout") === "success" ? <CheckoutDone usage={usage} /> : null}
        {overview ? (
          <>
            <WhatBroke overview={overview} names={names} alert={alertList?.[0]}
              stopped={stopped && { projectId: stopped.projectId, name: names.get(stopped.projectId) ?? "", before: stopped.before!.runs }}
              fixed={fixedIn && { step: fixedIn[1].fixed!.step, project: names.get(fixedIn[0]) ?? "" }} />
            {overview.totals.runs || overview.totals.before?.runs ? <RunsAndTotals overview={overview} months={months} /> : <section aria-label="This month" className="border border-[#262C35] bg-[#0E1115] max-sm:hidden">{months}</section>}
            {query && !active.length && !quiet.length ? (
              <p className="border border-[#262C35] bg-[#0E1115] px-4 py-8 text-center text-[13.5px] text-[#9BA3AF]">
                No project name contains “{query}”. <button type="button" onClick={() => onSearch("")} className="text-[#E6E9EE] underline underline-offset-4">Clear search</button>
              </p>
            ) : (
              <ProjectList overview={overview} active={active} quiet={quiet} total={projects.length} alerts={alerts} notes={notes} sort={sort} direction={direction} onSort={onSort} searching={Boolean(query.trim())} />
            )}
            <section aria-label="This month" className="border border-[#262C35] bg-[#0E1115] sm:hidden">{months}</section>
          </>
        ) : (
          <>
            {error ? (
              <p role="alert" className="border border-[#262C35] bg-[#111418] px-5 py-4 text-[14px] text-[#C9CED6]">Could not load the numbers. <button type="button" onClick={revalidate} className="text-white underline underline-offset-4">Try again</button></p>
            ) : (
              <>
                <div className="h-[146px] animate-pulse border border-[#262C35] bg-[#111418] motion-reduce:animate-none" aria-hidden />
                <div className="h-[182px] animate-pulse border border-[#262C35] bg-[#0E1115] motion-reduce:animate-none" aria-hidden />
              </>
            )}
            <ul aria-label="Projects" className="border border-[#262C35] bg-[#0E1115]">
              {quiet.map((project) => <li key={project._id} className="flex h-16 items-center border-t border-[#1F242C] px-5 first:border-t-0"><Link href={`/dashboard/${project._id}`} className="truncate text-[15px] font-semibold text-white underline-offset-4 hover:underline">{project.name}</Link></li>)}
            </ul>
          </>
        )}
      </div>
    </main>
  );
}
