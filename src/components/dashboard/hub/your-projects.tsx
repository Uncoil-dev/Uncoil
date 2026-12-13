"use client";

import Link from "next/link";
import { useState } from "react";
import { eyebrow } from "@/components/dashboard/settings-kit";
import { formatCost, relativeTime } from "@/components/dashboard/tracing/format";
import type { HubHour, HubProjectSummary } from "@/lib/hub-summary";

const HOUR = 3_600_000;
const hourLabel = (start: number) => new Date(start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** One card per project: a square for each of the last 24 hours, the day's numbers and whether it needs you. */
export function YourProjects({ projects, summaries, alerts }: {
  projects: { _id: string; name: string }[];
  summaries: Map<string, HubProjectSummary> | undefined;
  alerts: Map<string, number> | undefined;
}) {
  const [now] = useState(() => Date.now());
  return (
    <section aria-label="Your projects">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {projects.map((project) => (
          <ProjectCard key={project._id} project={project} summary={summaries?.get(project._id)} alerts={alerts?.get(project._id) ?? 0} now={now} />
        ))}
        <li>
          <Link href="/onboarding/project" className="flex h-full min-h-[13rem] flex-col items-center justify-center gap-2 border border-dashed border-[#262C35] p-4 text-center hover:border-[#F4D44D] focus-visible:border-[#F4D44D] focus-visible:outline-none">
            <span className={eyebrow}>+ New project</span>
            <span className="font-mono text-[11px] text-[#6B7380]">Each project gets its own keys and data</span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

function ProjectCard({ project, summary: s, alerts, now }: { project: { _id: string; name: string }; summary: HubProjectSummary | undefined; alerts: number; now: number }) {
  const base = `/dashboard/${project._id}`;
  const quiet = s ? s.lastActivityAt === null : false;
  return (
    <li className={`relative flex h-full flex-col gap-3 border bg-[#0E1115] p-4 focus-within:border-[#F4D44D] hover:border-[#F4D44D] ${alerts > 0 ? "border-[#5a2626]" : "border-[#1F242C]"}`} data-testid="hub-project-card">
      <Link href={`${base}/tracing`} className="truncate text-[15px] font-medium after:absolute after:inset-0 focus-visible:outline-none">
        {project.name}
      </Link>
      <div>
        <div className={`${eyebrow} mb-1.5 flex justify-between`}><span>Last 24 hours</span><span>now</span></div>
        {s ? <HourStrip hours={s.hours} base={base} /> : <div className="h-[14px] animate-pulse bg-[#111418]" aria-hidden />}
      </div>
      {quiet ? (
        <p className="min-h-[2.6rem] text-[12px] text-[#8B93A1]">Waiting for the first run. Connect your agent and its runs show up here.</p>
      ) : (
        <dl className="grid grid-cols-4 gap-2 font-mono">
          <Stat label="Runs" value={s ? String(s.runs24h) : "…"} />
          <Stat label="Failed" value={s ? String(s.failed24h) : "…"} bad={Boolean(s?.failed24h)} />
          <Stat label="Cost" value={s ? formatCost(s.cost24h) : "…"} />
          <Stat label="Month" value={s ? formatCost(s.monthCost) : "…"} />
        </dl>
      )}
      <div className="mt-auto flex justify-between gap-2 border-t border-[#161A20] pt-2.5 font-mono text-[11px] text-[#6B7380]">
        <span>{s?.lastActivityAt ? `Last run ${relativeTime(s.lastActivityAt, now)}` : s ? "No runs yet" : " "}</span>
        {quiet ? (
          <Link href={`${base}/quickstart`} className="relative z-10 text-[#8AB4FF] hover:underline">Set up →</Link>
        ) : alerts > 0 ? (
          <span className="text-[#FF8A8A]">{alerts >= 5 ? "5+" : alerts} open alert{alerts === 1 ? "" : "s"}</span>
        ) : s ? <span className="text-[#5BE3A0]">All good</span> : null}
      </div>
    </li>
  );
}

/** 24 squares, oldest first: brighter means busier, red means a run failed that hour. Each opens that hour in Tracing. */
export function HourStrip({ hours, base }: { hours: HubHour[]; base: string }) {
  const busiest = Math.max(1, ...hours.map((h) => h.runs));
  return (
    <ol className="relative z-10 grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[3px]" aria-label="Runs per hour, last 24 hours">
      {hours.map((h, i) => {
        const label = `${hourLabel(h.start)}–${hourLabel(h.start + HOUR)} · ${h.runs} run${h.runs === 1 ? "" : "s"}${h.failed ? ` · ${h.failed} failed` : ""}`;
        const color = h.failed ? "#FF6B6B" : h.runs ? `rgba(244,212,77,${(0.25 + 0.75 * (h.runs / busiest)).toFixed(2)})` : "#161A20";
        const square = <span className="block aspect-square" style={{ background: color }} />;
        return (
          <li key={h.start} className="group relative">
            {h.runs ? (
              <Link href={`${base}/tracing?from=${h.start}&to=${h.start + HOUR - 1}`} aria-label={label} className="block focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E6E9EE] hover:outline hover:outline-2 hover:outline-[#E6E9EE]">{square}</Link>
            ) : <span aria-label={label} role="img">{square}</span>}
            <span className={`pointer-events-none absolute bottom-full ${i < 12 ? "left-0" : "right-0"} z-20 mb-2 hidden whitespace-nowrap bg-[#E6E9EE] px-2 py-1 font-mono text-[11px] text-[#0B0D10] shadow-[3px_3px_0_#F4D44D] group-focus-within:block group-hover:block`}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Stat({ label, value, bad }: { label: string; value: string; bad?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[9px] uppercase tracking-[0.12em] text-[#8B93A1]">{label}</dt>
      <dd className={`mt-1 truncate text-[15px] ${bad ? "text-[#FF8A8A]" : "text-[#E6E9EE]"}`}>{value}</dd>
    </div>
  );
}
