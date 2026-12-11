"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";
import { tracingHref } from "@/lib/tracing-href";
import { useProjectStats } from "@/hooks/use-project-stats";
import { AgentsTable } from "../agents-table";
import { SetupBrokeNotice } from "../setup-broke-notice";
import { FailOpenAlert } from "../fail-open-alert";
import { OrchestrationSavings } from "../orchestration-savings";
import { fillBuckets, HOME_LOOK_STORAGE_KEY, HOME_LOOKS, homeVerdict, readLook, type HomeLook } from "./home-summary";
import { button, MoneyWent, VerdictPanel, Vitals, WhatBroke, type HomeData } from "./home-parts";
import { BiggestProblem, RunWall, SinceYesterday, TodoList, VitalsColumn } from "./home-looks";

const RANGES = [1, 7, 30, 90] as const;
const lookListeners = new Set<() => void>();
const subscribeLook = (listener: () => void) => { lookListeners.add(listener); return () => { lookListeners.delete(listener); }; };
const label = "font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B93A1]";

/** Project home in one of three looks the viewer picks: what's wrong first, a wall of every run, or a worst-first to-do list. */
export function ProjectHome({ projectId }: { projectId: string }) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const requested = Number(searchParams.get("range"));
  const days = (RANGES as readonly number[]).includes(requested) ? requested : 7;
  const project = useQuery(api.projects.getProject, { projectId: projectId as Id<"projects"> });
  const { stats: costStats } = useProjectStats({ projectId, range: days });
  // Kept with the window it was fetched for, so a range switch never shows the old window's numbers under the new label.
  const [loaded, setLoaded] = useState<{ days: number; body: HomeData } | null>(null);
  const data = loaded?.days === days ? loaded.body : null;
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const storedLook = useSyncExternalStore(subscribeLook, () => readLook(readLocalStorage(HOME_LOOK_STORAGE_KEY)), () => null);
  const look = readLook(searchParams.get("look")) ?? storedLook ?? "status";

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      const to = Date.now();
      const params = new URLSearchParams({ from: String(to - days * 86_400_000), to: String(to), errors: "1", pageSize: "1" });
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/traces?${params}`);
        if (!response.ok) throw new Error(String(response.status));
        const next = (await response.json()) as HomeData;
        if (!cancelled) { setLoaded({ days, body: next }); setFailed(false); setNow(Date.now()); }
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 15_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [projectId, days]);

  const bars = useMemo(() => data ? fillBuckets(data.histogram.buckets, data.histogram.bucketSeconds, data.range.from, data.range.to) : [], [data]);
  const groups = data?.errorGroups?.groups.filter((g) => !g.resolved) ?? [];
  const verdict = data ? homeVerdict(data.stats, groups, days) : null;
  const tracing = (filters: Record<string, string> = {}) => tracingHref(projectId, days, filters);
  const setRange = (value: number) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set("range", String(value));
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const setLook = (value: HomeLook) => {
    writeLocalStorage(HOME_LOOK_STORAGE_KEY, value);
    lookListeners.forEach((listener) => listener());
    const next = new URLSearchParams(searchParams.toString());
    next.delete("look");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  const agents = <AgentsTable projectId={projectId} />;
  const money = <MoneyWent models={costStats?.modelCosts ?? []} costsHref={`/dashboard/${projectId}/costs`} />;
  const verdictPanel = (compact: boolean) => <VerdictPanel verdict={verdict} data={data} bars={bars} days={days} now={now} failed={failed} projectId={projectId} tracing={tracing} compact={compact} />;

  return (
    <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-4 bg-[#0B0D10] p-4 text-[#E6E9EE] sm:p-6" data-testid="project-home">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className={label}>Project home</p>
          <h1 className="mt-2 truncate font-pixel text-4xl tracking-[-0.05em]">{project?.name ?? " "}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
        <div className="flex border border-[#262C35]" role="group" aria-label="Page look">
          {HOME_LOOKS.map((item) => (
            <button key={item.id} type="button" aria-pressed={look === item.id} onClick={() => setLook(item.id)}
              className={`${button} border-0 ${look === item.id ? "bg-[#F4D44D] text-[#0B0D10]" : "text-[#8B93A1] hover:text-[#E6E9EE]"}`}>
              {item.name}
            </button>
          ))}
        </div>
        <div className="flex border border-[#262C35]" role="group" aria-label="Time range">
          {RANGES.map((value) => (
            <button key={value} type="button" aria-pressed={days === value} onClick={() => setRange(value)}
              className={`${button} border-0 ${days === value ? "bg-[#E6E9EE] text-[#0B0D10]" : "text-[#8B93A1] hover:text-[#E6E9EE]"}`}>
              {value === 1 ? "24h" : `${value}d`}
            </button>
          ))}
        </div>
        </div>
      </header>

      <SetupBrokeNotice projectId={projectId} />
      <FailOpenAlert projectId={projectId} />

      {look === "status" ? (
        <>
          {verdictPanel(false)}
          <Vitals data={data} bars={bars} days={days} tracing={tracing} />
          <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
            <WhatBroke groups={groups} total={data?.errorGroups?.total ?? 0} now={now} tracing={tracing} loaded={Boolean(data)} />
            {agents}
          </div>
          {money}
        </>
      ) : look === "wall" ? (
        <>
          <RunWall data={data} bars={bars} projectId={projectId} />
          <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
            <SinceYesterday bars={bars} now={now} bucketSeconds={data?.histogram.bucketSeconds ?? 86_400} />
            <BiggestProblem group={groups[0]} more={Math.max(0, groups.length - 1)} now={now} tracing={tracing} />
            {money}
          </div>
          {agents}
        </>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px] [&>*]:min-w-0">
          <div className="grid gap-4">
            {data && data.stats.traces === 0 ? verdictPanel(true) : <TodoList groups={groups} bars={bars} bucketSeconds={data?.histogram.bucketSeconds ?? 86_400} now={now} loaded={Boolean(data)} tracing={tracing} />}
          </div>
          <div className="grid gap-4">
            <VitalsColumn data={data} />
            {money}
          </div>
          <div className="lg:col-span-2">{agents}</div>
        </div>
      )}
      <OrchestrationSavings projectId={projectId} range={days} />
    </div>
  );
}

