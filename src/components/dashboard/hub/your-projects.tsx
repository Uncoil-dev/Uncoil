"use client";

import Link from "next/link";
import { useState } from "react";
import { formatCost, formatDuration, relativeTime } from "@/components/dashboard/tracing/format";
import type { HubHour, HubProjectSummary } from "@/lib/hub-summary";

const HOUR = 3_600_000;
const hourLabel = (start: number) => new Date(start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const dim = "text-[#9BA3AF]";
const head = `px-3 py-2 text-left font-mono text-[10px] font-normal uppercase tracking-[0.12em] ${dim}`;

/** One row per project: the last 24 hours as hourly squares, the day's numbers and whether it needs you. Each name opens the project's Home. */
export function YourProjects({ projects, summaries, alerts }: {
  projects: { _id: string; name: string }[];
  summaries: Map<string, HubProjectSummary> | undefined;
  alerts: Map<string, number> | undefined;
}) {
  const [now] = useState(() => Date.now());
  return (
    <section aria-label="Your projects" className="border border-[#1F242C] bg-[#0E1115]">
      <table className="w-full table-fixed border-collapse text-[13px]">
        <thead className="border-b border-[#1F242C]">
          <tr>
            <th scope="col" className={`${head} w-auto`}>Project</th>
            <th scope="col" className={`${head} hidden w-[220px] lg:table-cell`}>Last 24 hours</th>
            <th scope="col" className={`${head} w-[72px] text-right`}>Runs</th>
            <th scope="col" className={`${head} w-[64px] text-right`}>Failed</th>
            <th scope="col" className={`${head} hidden w-[84px] text-right sm:table-cell`}>Spent</th>
            <th scope="col" className={`${head} hidden w-[96px] text-right md:table-cell`}>Typical</th>
            <th scope="col" className={`${head} hidden w-[84px] text-right md:table-cell`}>Last run</th>
            <th scope="col" className={`${head} hidden w-[180px] sm:table-cell`}>Status</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((project) => (
            <ProjectRow key={project._id} project={project} summary={summaries?.get(project._id)} alerts={alerts?.get(project._id) ?? 0} now={now} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

const cell = "border-t border-[#161A20] px-3 py-2.5 align-middle";
const num = `${cell} text-right font-mono tabular-nums`;

function ProjectRow({ project, summary: s, alerts, now }: {
  project: { _id: string; name: string }; summary: HubProjectSummary | undefined; alerts: number; now: number;
}) {
  const base = `/dashboard/${project._id}`;
  const wait = "…";
  const runsNote = s && (s.runs24h || s.prevRuns24h) ? `${s.prevRuns24h} the day before` : undefined;
  return (
    <tr className="hover:bg-[#13171C]" data-testid="hub-project-row">
      <td className={`${cell} min-w-0`}>
        <span className="flex min-w-0 items-baseline gap-2">
          <Link href={base} className="truncate font-medium text-[#E6E9EE] underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">{project.name}</Link>
          {s?.environments[0] ? <span className={`hidden shrink-0 font-mono text-[11px] sm:inline ${dim}`}>{s.environments[0]}</span> : null}
        </span>
        <span className="mt-0.5 block truncate text-[12px] sm:hidden"><Status base={base} summary={s} alerts={alerts} /></span>
      </td>
      <td className={`${cell} hidden lg:table-cell`}>{s ? <HourStrip hours={s.hours} base={base} /> : <div className="h-[8px] animate-pulse bg-[#111418]" aria-hidden />}</td>
      <td className={num} title={runsNote}>{s ? s.runs24h.toLocaleString() : wait}</td>
      <td className={`${num} ${s?.failed24h ? "text-[#FF6B5E]" : dim}`}>{s ? s.failed24h.toLocaleString() : wait}</td>
      <td className={`${num} hidden sm:table-cell`}>{s ? formatCost(s.cost24h) : wait}</td>
      <td className={`${num} hidden md:table-cell`}>{s ? (s.medianMs24h === null ? "–" : formatDuration(s.medianMs24h)) : wait}</td>
      <td className={`${num} hidden md:table-cell ${dim}`}>{s ? lastRun(s.lastActivityAt, now) : wait}</td>
      <td className={`${cell} hidden truncate sm:table-cell`}><Status base={base} summary={s} alerts={alerts} /></td>
    </tr>
  );
}

/** When the last run came in: relative within a day, the date after that. */
export function lastRun(at: string | null, now: number) {
  if (!at) return "never";
  const t = Date.parse(at);
  return now - t < 24 * HOUR ? relativeTime(at, now) : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** The one thing to know about a project right now, most urgent first. */
export function projectStatus(s: HubProjectSummary | undefined, alerts: number): { text: string; bad?: boolean; setup?: boolean } | null {
  if (!s) return null;
  if (alerts > 0) return { text: `${alerts >= 5 ? "5+" : alerts} open alert${alerts === 1 ? "" : "s"}`, bad: true };
  if (s.lastActivityAt === null) return { text: "Waiting for the first run", setup: true };
  if (s.failed24h > 0) return { text: `${Math.max(1, Math.round((100 * s.failed24h) / Math.max(s.runs24h, s.failed24h)))}% of runs failed`, bad: true };
  if (s.runs24h === 0) return { text: "No runs in 24 hours" };
  return { text: "All good" };
}

function Status({ base, summary, alerts }: { base: string; summary: HubProjectSummary | undefined; alerts: number }) {
  const status = projectStatus(summary, alerts);
  if (!status) return null;
  if (status.setup) return <Link href={`${base}/quickstart`} className="text-[#E6E9EE] underline underline-offset-4">{status.text}</Link>;
  return <span className={status.bad ? "text-[#FF6B5E]" : dim}>{status.text}</span>;
}

/** 24 squares, oldest first: brighter means busier, red means a run failed that hour. Each opens that hour in Tracing. */
export function HourStrip({ hours, base }: { hours: HubHour[]; base: string }) {
  const busiest = Math.max(1, ...hours.map((h) => h.runs));
  return (
    <ol className="relative z-10 grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[3px]" aria-label="Runs per hour, last 24 hours">
      {hours.map((h, i) => {
        const label = `${hourLabel(h.start)}–${hourLabel(h.start + HOUR)} · ${h.runs} run${h.runs === 1 ? "" : "s"}${h.failed ? ` · ${h.failed} failed` : ""}`;
        const color = h.failed ? "#FF6B5E" : h.runs ? `rgba(230,233,238,${(0.18 + 0.5 * (h.runs / busiest)).toFixed(2)})` : "#161A20";
        const square = <span className="block h-[10px]" style={{ background: color }} />;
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
