import { costText, formatCost, formatDuration } from "@/components/dashboard/tracing/format";
import { homeTracingHref } from "@/lib/tracing-href";
import type { AgentVersions } from "@/lib/tinybird";
import { FEED_DAYS, type FeedGroup, type FeedItem } from "./home-feed";

export type DayStats = { traces: number; errors: number; totalCostUsd: number; unknownCostSteps?: number; p95DurationMs: number; runningTraces: number };
export type Previous = { traces: number; costUsd: number; unknownCostSteps?: number };
export type Tile = { label: string; page: string; href: string; value: string; note: string; bad?: boolean };

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);

/** "+6% vs the day before", or a plain line when there is nothing to compare with. */
export function runsChange(now: number, before: number) {
  if (!before) return now ? "none yesterday" : "none yesterday either";
  const change = Math.round(((now - before) / before) * 100);
  return change === 0 ? "same as yesterday" : `${change > 0 ? "+" : ""}${change}% vs yesterday`;
}

/** "up $4.10 vs the day before" or "down ..."; null when spend did not move. */
export function spendChange(now: number, before: number) {
  const diff = now - before;
  if (Math.abs(diff) < 0.005) return "same as yesterday";
  return `${diff > 0 ? "up" : "down"} ${formatCost(Math.abs(diff))} vs yesterday`;
}

/** The six numbers across the top of Home, each linking to the page that explains it. */
export function buildTiles({ projectId, stats, previous, openProblems, openCapped = false, newProblems, firstVisit = false, lastRun }: {
  projectId: string; stats: DayStats; previous: Previous | null; openProblems: number; openCapped?: boolean; newProblems: number; firstVisit?: boolean; lastRun: string;
}): Tile[] {
  const base = `/dashboard/${projectId}`;
  return [
    { label: "Runs, 24h", page: "Tracing", href: homeTracingHref(projectId, 1), value: stats.traces.toLocaleString(),
      note: previous ? runsChange(stats.traces, previous.traces) : "last 24 hours" },
    { label: "Failed", page: "Tracing", href: homeTracingHref(projectId, 1, { failedOnly: "1" }), value: stats.errors.toLocaleString(),
      note: `${percent(stats.errors, stats.traces)}% of runs`, bad: stats.errors > 0 },
    { label: "Spent", page: "Costs", href: `${base}/costs${stats.traces ? "?range=24h" : ""}`, value: costText(stats.totalCostUsd, stats.unknownCostSteps),
      note: stats.unknownCostSteps || previous?.unknownCostSteps ? "some steps have no price" : previous ? (previous.traces ? spendChange(stats.totalCostUsd, previous.costUsd) : runsChange(stats.traces, 0)) : "last 24 hours" },
    { label: "Slowest 5%", page: "Tracing", href: homeTracingHref(projectId, 1, { sort: "latency", dir: "desc" }),
      value: stats.traces ? formatDuration(stats.p95DurationMs) : "–", note: stats.traces ? "took longer than this" : "no runs yet" },
    { label: "Open problems", page: "Tracing", href: homeTracingHref(projectId, FEED_DAYS, { panel: "errors" }), value: `${openProblems.toLocaleString()}${openCapped ? "+" : ""}`,
      note: firstVisit ? `in the last ${FEED_DAYS} days` : newProblems ? `${newProblems} new since you left` : "nothing new since you left", bad: newProblems > 0 },
    { label: "Running now", page: "Tracing", href: homeTracingHref(projectId, 1), value: stats.runningTraces.toLocaleString(), note: `last run ${lastRun}` },
  ];
}

/** Short word shown before each change, so the kind of change reads before its text. */
export function feedTag(item: FeedItem) {
  if (item.id === "older") return "STILL";
  const kind = item.id.split(":")[0];
  return ({ new: "NEW", back: "BACK", fixed: "FIXED", prompt: "PROMPT", rule: "ALERT", alert: item.title === "Slow run" ? "SLOW" : "COST" } as Record<string, string>)[kind] ?? "NOTE";
}

/** Unresolved error groups, most runs first, for the "Top failures" list. */
export function topFailures(groups: FeedGroup[], limit = 4) {
  return groups.filter((g) => !g.resolved).sort((a, b) => b.traces - a.traces).slice(0, limit);
}

/** Each agent's newest prompt version with how its runs did. */
export function latestVersions(agents: AgentVersions[]) {
  return agents.flatMap((agent) => {
    const newest = [...agent.versions].sort((a, b) => b.number - a.number)[0];
    return newest ? [{ agent: agent.agent, number: newest.number, successRate: newest.successRate, avgCostUsd: newest.avgCostUsd, unknownCostSteps: newest.unknownCostSteps, id: newest.id }] : [];
  });
}
