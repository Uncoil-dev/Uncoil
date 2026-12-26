import Link from "next/link";
import { costText, formatDuration, relativeTime, runRecovered, runRunning } from "@/components/dashboard/tracing/format";
import { failedStepsText } from "@/components/dashboard/recovered-badge";
import { attentionHref } from "@/components/dashboard/hub/attention-items";
import type { AgentVersions } from "@/lib/tinybird";

type Hour = { start: number; runs: number; failed: number };
export type ChartPin = { at: number; label: string };
export type LatestRun = { runId: string; traceName: string; startedAt: string; durationMs: number; totalCostUsd: number; unknownCostSteps?: number; errorCount: number; recovered?: number | boolean; running?: number | boolean | string; inputPreview?: string };

const HOUR = 3_600_000;
const dim = "text-[#9BA3AF]";

/** Prompt versions that went out inside the chart's window, as pins on the hour they started. */
export function versionPins(agents: AgentVersions[], windowStart: number, now: number): ChartPin[] {
  return agents.flatMap((agent) => agent.versions
    .filter((v) => v.number > 1 && Date.parse(v.startedAt) >= windowStart && Date.parse(v.startedAt) <= now)
    .map((v) => ({ at: Date.parse(v.startedAt), label: `${agent.agent} v${v.number}` })));
}

/** Where a time falls across the 24 hourly bars, as a share of the chart width (null outside it). */
export function chartPosition(at: number, windowStart: number) {
  const share = (at - windowStart) / (24 * HOUR);
  return share >= 0 && share <= 1 ? share : null;
}

/** Where the "since you left" shading starts: the whole chart when the visit was more than a day ago, none when there was no visit. */
export function awayShare(since: number | null, windowStart: number) {
  if (since === null || since > windowStart + 24 * HOUR) return null;
  return Math.max(0, (since - windowStart) / (24 * HOUR));
}

/** Runs per hour for the last day, failures in red, with the viewer's last visit and prompt changes marked. */
export function DayChart({ hours, windowStart, since, pins, base }: { hours: Hour[]; windowStart: number; since: number | null; pins: ChartPin[]; base: string }) {
  const busiest = Math.max(1, ...hours.map((h) => h.runs));
  const away = awayShare(since, windowStart);
  const placed = pins.flatMap((pin) => { const x = chartPosition(pin.at, windowStart); return x === null ? [] : [{ ...pin, x }]; });
  const summary = `${hours.reduce((n, h) => n + h.runs, 0)} runs and ${hours.reduce((n, h) => n + h.failed, 0)} failed in the last 24 hours`;
  return (
    <div className="px-3 pb-2 pt-3">
      <div className="relative h-[132px]" role="group" aria-label={summary}>
        {away !== null ? (
          <div className="absolute inset-y-0 right-0 border-l border-dashed border-[#6B7380] bg-[#E6E9EE]/[0.03]" style={{ left: `${away * 100}%` }}>
            <span className={`absolute ${away > 0.6 ? "right-1.5" : "left-1.5"} top-0 whitespace-nowrap font-mono text-[11px] ${dim}`}>since you left</span>
          </div>
        ) : null}
        <ol className="absolute inset-x-0 bottom-0 top-5 grid grid-cols-[repeat(24,minmax(0,1fr))] items-end gap-[3px]">
          {hours.map((h) => {
            const height = (h.runs / busiest) * 100;
            const label = `${new Date(h.start).getHours()}:00 · ${h.runs} run${h.runs === 1 ? "" : "s"}${h.failed ? `, ${h.failed} failed` : ""}`;
            return (
              <li key={h.start} className="flex h-full items-end">
                <Link href={`${base}/tracing?from=${h.start}&to=${h.start + HOUR - 1}&environment=all`} aria-label={label} title={label}
                  className="flex h-full w-full flex-col justify-end hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#E6E9EE]">
                  <span className="flex w-full flex-col" style={{ height: `${Math.max(height, h.runs ? 3 : 1)}%` }}>
                    <span className="block w-full flex-1 bg-[#6B7380]" />
                    {h.failed ? <span className="block w-full bg-[#FF6B5E]" style={{ height: `${(h.failed / h.runs) * 100}%`, minHeight: 2 }} /> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
        {placed.map((pin) => (
          <div key={`${pin.label}-${pin.at}`} className="pointer-events-none absolute bottom-0 top-5 border-l border-[#E6E9EE]" style={{ left: `${pin.x * 100}%` }}>
            <span className={`absolute top-0 whitespace-nowrap bg-[#0E1115] px-1 font-mono text-[11px] text-[#E6E9EE] ${pin.x > 0.6 ? "right-1" : "left-1"}`}>{pin.label}</span>
          </div>
        ))}
      </div>
      <div className={`mt-1.5 flex justify-between font-mono text-[11px] ${dim}`}><span>24h ago</span><span>12h</span><span>now</span></div>
      <p className={`mt-1 flex flex-wrap gap-x-4 font-mono text-[11px] ${dim}`}>
        <span><span className="mr-1.5 inline-block size-2 bg-[#6B7380]" aria-hidden />runs</span>
        <span><span className="mr-1.5 inline-block size-2 bg-[#FF6B5E]" aria-hidden />failed</span>
        <span><span className="mr-1.5 inline-block h-2 w-px bg-[#E6E9EE]" aria-hidden />prompt change</span>
      </p>
    </div>
  );
}

/** The newest runs, each opening its trace. */
export function LatestRuns({ rows, projectId, now }: { rows: LatestRun[]; projectId: string; now: number }) {
  if (!rows.length) return <p className={`px-3 py-4 text-[13px] ${dim}`}>No runs in the last 24 hours.</p>;
  return (
    <ol>
      {rows.slice(0, 5).map((row) => (
        <li key={row.runId} className="border-t border-[#161A20] first:border-t-0">
          <Link href={attentionHref(projectId, row.runId)} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-baseline gap-x-3 px-3 py-2 text-[12.5px] hover:bg-[#13171C] focus-visible:bg-[#13171C] focus-visible:outline-none sm:grid-cols-[56px_minmax(0,1fr)_auto_64px_minmax(64px,auto)]">
            <span className={`font-mono text-[11px] ${dim}`}>{relativeTime(row.startedAt, now)}</span>
            <span className="min-w-0 truncate">{row.traceName || "run"}{row.inputPreview ? <span className={dim}> · {row.inputPreview}</span> : null}</span>
            <span className={`font-mono text-[11px] ${runRunning(row) ? dim : runRecovered(row) ? "text-[#F4D44D]" : row.errorCount ? "text-[#FF6B5E]" : dim}`}>{runRunning(row) ? "running" : runRecovered(row) ? failedStepsText(Number(row.errorCount)) : row.errorCount ? "failed" : "ok"}</span>
            <span className="hidden text-right font-mono sm:block">{formatDuration(row.durationMs)}</span>
            <span className="hidden whitespace-nowrap text-right font-mono sm:block">{costText(row.totalCostUsd, row.unknownCostSteps)}</span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
