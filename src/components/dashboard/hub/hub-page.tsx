"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { eyebrow } from "@/components/dashboard/settings-kit";
import { formatCost } from "@/components/dashboard/tracing/format";
import { readLocalStorage } from "@/lib/safe-storage";
import { resumeProjectId } from "@/lib/hub-summary";
import { NeedsAttention } from "./needs-attention";
import { YourProjects } from "./your-projects";
import { WhatsNew } from "./whats-new";
import { JumpTo } from "./jump-to";
import { QuickStart } from "./quick-start";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

type HubProject = { _id: string; name: string };

/** The page before the dashboard: all projects at a glance, then the sections that help pick what to do next. */
export function HubPage({ projects }: { projects: HubProject[] }) {
  const summaries = useQuery(api.projects.getHubSummaries, {});
  const resumeId = useMemo(() => resumeProjectId(projects.map((p) => p._id), readLocalStorage(LAST_PROJECT_STORAGE_KEY)), [projects]);
  const resume = projects.find((p) => p._id === resumeId);
  const monthCost = summaries?.reduce((sum, s) => sum + s.monthCost, 0);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8 text-[#E6E9EE]" data-testid="projects-hub">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className={eyebrow}>All projects</p>
          <h1 className="mt-2 font-pixel text-4xl tracking-[-0.05em]">Your projects</h1>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div className="text-right">
            <p className={eyebrow}>Spent this month</p>
            <p className="mt-1 font-mono text-xl" data-testid="hub-month-cost">{monthCost === undefined ? "…" : formatCost(monthCost)}</p>
          </div>
          {resume ? (
            <Link href={`/dashboard/${resume._id}/tracing`} className="border border-[#F4D44D] bg-[#F4D44D] px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-[#0B0D10] hover:bg-[#fff4b5]" data-testid="hub-resume">
              Pick up where you left off: {resume.name}
            </Link>
          ) : null}
        </div>
      </header>

      <div className="mt-6 grid gap-6">
        <YourProjects projects={projects} summaries={summaries} />
        <NeedsAttention projects={projects} />
        <WhatsNew />
        <QuickStart projects={projects} />
        <JumpTo projects={projects} />
      </div>
    </main>
  );
}
