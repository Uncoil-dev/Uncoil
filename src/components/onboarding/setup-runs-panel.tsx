"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { formatCost } from "@/components/dashboard/tracing/format";
import { onOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { isSetupCheckRun } from "@/lib/onboarding-runs";

type PanelRun = { runId: string; status: string; spanCount: number; totalCostUsd: number; primaryModel?: string };

const noSubscribe = () => () => {};
const readProjectId = () => window.sessionStorage.getItem("uncoil.onboarding.projectId") ?? "";
const readProjectName = () => window.sessionStorage.getItem("uncoil.onboarding.projectName") ?? "";

/** The agent's own runs, newest first, without the setup checks that onboarding and `doctor` send. */
export function agentRunsForPanel<T extends { runId: string }>(runs: readonly T[] | undefined, limit = 5): T[] {
  return (runs ?? []).filter((run) => !isSetupCheckRun(run.runId)).slice(0, limit);
}

const columns = "grid grid-cols-[72px_minmax(0,1fr)_64px] gap-3 px-4 sm:grid-cols-[72px_minmax(0,1fr)_64px_80px_84px]";

function Ghosts({ count }: { count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <div key={i} aria-hidden="true" className={`${columns} h-11 items-center border-b border-[#141820]`}>
      <i className="block h-2 w-3/5 bg-[#161A20]" />
      <i className="block h-2 bg-[#161A20]" style={{ width: `${[70, 55, 80, 45, 62][i % 5]}%` }} />
      <i className="block h-2 w-1/2 bg-[#161A20]" />
      <i className="hidden h-2 w-3/5 bg-[#161A20] sm:block" />
      <i className="hidden h-2 w-2/3 bg-[#161A20] sm:block" />
    </div>
  ));
}

/**
 * The new project's Runs list beside the setup steps. It reads the same live query as the dashboard,
 * so a run shows up the moment the ingest API stores it, with no polling.
 */
export function SetupRunsPanel({ hasProject }: { hasProject: boolean }) {
  const projectId = useSyncExternalStore(noSubscribe, readProjectId, () => "");
  const storedName = useSyncExternalStore(noSubscribe, readProjectName, () => "");
  const [draftName, setDraftName] = useState("");
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => onOnboardingDraft((draft) => { if (draft.name !== undefined) setDraftName(draft.name); }), []);
  const live = hasProject && Boolean(projectId);
  const runs = useQuery(api.agentRuns.listByProject, live ? { projectId: projectId as Id<"projects"> } : "skip");
  const shown = agentRunsForPanel(runs as PanelRun[] | undefined);
  const waiting = live && shown.length === 0;
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, [waiting]);

  const name = (hasProject ? storedName : draftName.trim()) || "my-first-agent";
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  return (
    <section aria-label="Runs in this project" className="self-start">
      <div className="border border-[#262C35] bg-[#0E1115] font-mono">
        <div className="flex h-11 items-center gap-2 border-b border-[#1F242C] px-4 text-[12px]">
          <span className="truncate text-[#E6E9EE]">{name}</span>
          <span className="text-[#6B7380]">/ Runs</span>
          {shown.length > 0 ? <span className="ml-auto text-[10px] uppercase tracking-[0.14em] text-[#f4d44d]">First run in</span> : null}
        </div>
        <div className={`${columns} h-8 items-center border-b border-[#1F242C] text-[10px] uppercase tracking-[0.12em] text-[#6B7380]`}>
          <span>Status</span><span>Run</span><span>Steps</span><span className="hidden sm:block">Cost</span><span className="hidden sm:block" />
        </div>
        <div role="status" aria-live="polite">
          {!live ? (
            <p className="flex h-11 items-center gap-3 border-b border-[#1F242C] px-4 text-[12px] text-[#8B93A1]">
              <span aria-hidden="true" className="size-2 bg-[#3a3f47]" />
              Runs show up here once your project exists
            </p>
          ) : waiting ? (
            <p className="flex h-11 items-center gap-3 border-b border-[#1F242C] bg-[#111418] px-4 text-[12px] text-[#E6E9EE]">
              <span aria-hidden="true" className="size-2 animate-pulse bg-[#f4d44d] motion-reduce:animate-none" />
              Listening for your first run
              <span className="ml-auto tabular-nums text-[11px] text-[#8B93A1]">{clock}</span>
            </p>
          ) : (
            shown.map((run, i) => (
              <Link key={run.runId} href={`/dashboard/${projectId}/runs/${encodeURIComponent(run.runId)}`} className={`${columns} h-11 items-center border-b border-[#161A20] text-[11.5px] text-[#C9CED6] transition-colors hover:bg-[#14171c] ${i === 0 ? "bg-[#14171c] shadow-[inset_3px_0_0_#f4d44d]" : ""}`}>
                <span className={`w-max px-1.5 py-0.5 text-[10px] uppercase tracking-[0.08em] ${run.status === "failed" ? "border border-[#f4d44d] text-[#f4d44d]" : "bg-[#f4d44d] text-[#090909]"}`}>{run.status === "completed" ? "ok" : run.status}</span>
                <span className="truncate">{run.primaryModel ?? run.runId}</span>
                <span>{run.spanCount} {run.spanCount === 1 ? "step" : "steps"}</span>
                <span className="hidden sm:block">{formatCost(run.totalCostUsd)}</span>
                <span className="hidden text-[#f4d44d] sm:block">Open run →</span>
              </Link>
            ))
          )}
          <Ghosts count={Math.max(0, 5 - shown.length)} />
        </div>
      </div>
      <p className="mt-2.5 font-sans text-[12px] leading-5 text-[#6B7380]">
        {shown.length > 0 ? "Your run is in. Open it to see every step, tool call and cost." : "This is your project's Runs page. It fills in live, the second a run arrives."}
      </p>
    </section>
  );
}
