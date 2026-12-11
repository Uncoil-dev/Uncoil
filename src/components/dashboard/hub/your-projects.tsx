"use client";

import Link from "next/link";
import { useState } from "react";
import { card, eyebrow } from "@/components/dashboard/settings-kit";
import { formatCost, relativeTime } from "@/components/dashboard/tracing/format";
import type { HubProjectSummary } from "@/lib/hub-summary";

type Summary = HubProjectSummary & { projectId: string };

/** One card per project: today's runs, cost and failures, last activity. Clicking opens the project. */
export function YourProjects({ projects, summaries }: { projects: { _id: string; name: string }[]; summaries: Summary[] | undefined }) {
  const [now] = useState(() => Date.now());
  const byId = new Map(summaries?.map((s) => [s.projectId, s]));
  return (
    <section aria-label="Your projects">
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {projects.map((project) => {
          const s = byId.get(project._id);
          return (
            <li key={project._id}>
              <Link href={`/dashboard/${project._id}/tracing`} className={`${card} block p-4 transition-colors hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none`} data-testid="hub-project-card">
                <p className="truncate text-[15px] font-medium">{project.name}</p>
                {s ? (
                  <dl className="mt-4 grid grid-cols-3 gap-2 font-mono">
                    <Stat label="Runs today" value={String(s.runsToday)} />
                    <Stat label="Cost today" value={formatCost(s.costToday)} />
                    <Stat label="Failed" value={String(s.failedToday)} bad={s.failedToday > 0} />
                  </dl>
                ) : (
                  <div className="mt-4 h-9 animate-pulse bg-[#111418]" aria-hidden />
                )}
                <p className="mt-4 font-mono text-[11px] text-[#6B7380]">
                  {s ? (s.lastActivityAt ? `Last activity ${relativeTime(s.lastActivityAt, now)}` : "No runs yet") : " "}
                </p>
              </Link>
            </li>
          );
        })}
        <li>
          <Link href="/onboarding/project" className={`${card} flex h-full min-h-[8.5rem] items-center justify-center border-dashed p-4 hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none`}>
            <span className={eyebrow}>+ New project</span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div>
      <dt className="text-[9px] uppercase tracking-[0.12em] text-[#8B93A1]">{label}</dt>
      <dd className={`mt-1 text-[15px] ${bad ? "text-[#FF8A8A]" : "text-[#E6E9EE]"}`}>{value}</dd>
    </div>
  );
}
