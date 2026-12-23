import { formatCost, formatDuration, parseTime } from "@/components/dashboard/tracing/format";
import { attentionHref } from "@/components/dashboard/hub/attention-items";
import { homeTracingHref } from "@/lib/tracing-href";
import { alertRunsLink } from "@/lib/alert-links";
import type { AgentVersions } from "@/lib/tinybird";

export type FeedGroup = {
  id: string; tool: string; errorType: string; message: string; traces: number; users: number; firstSeen: string; lastSeen: string;
  /** Runs that hit the error but got past it, and runs still going. Neither ended failed. */
  recoveredTraces?: number; runningTraces?: number;
  /** The newest run that ended failed this way, when there is one. */
  sampleRunId?: string;
  resolved?: boolean; cameBack?: boolean;
  fixCheck?: { status: string; since: string; runsAfter: number; failedAfter: number };
};
export type FeedAlert = { _id: string; runId: string; type: string; message: string; triggeredAt: string };
/** An alert rule or cost budget that is over its limit right now. */
export type FiringRule = { ruleId: string; name: string; metric: string; environment?: string; message: string; triggeredAt: string };
export type FeedTone = "bad" | "warn" | "good" | "info";
export type FeedItem = { id: string; at: number; tone: FeedTone; title: string; detail: string; actions: { label: string; href: string }[] };

/** The feed and its links cover the last 7 days, the longest absence the page looks back over. */
export const FEED_DAYS = 7;
const TONE_RANK: Record<FeedTone, number> = { bad: 0, warn: 1, good: 2, info: 3 };
const ALERT_TITLE: Record<string, string> = { cost_exceeded: "Cost spike", duration_exceeded: "Slow run" };

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const pct = (rate: number) => `${Math.round(rate * 100)}%`;
/** A problem outside any tool, such as a call that never connected, has only its error type. */
export const groupName = (g: Pick<FeedGroup, "tool" | "errorType">) => (g.tool ? `${g.tool} · ${g.errorType}` : g.errorType);

/** An error message as a sentence. Only a plain first word is capitalised, so a field name stays as written. */
function sentence(message: string) {
  if (!message) return "No error message recorded.";
  const text = /^[a-z]+(?=[\s,:;]|$)/.test(message) ? message.charAt(0).toUpperCase() + message.slice(1) : message;
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

/**
 * Error groups as problems: `traces` counts only the runs that ended failed, and an open group with none is left out,
 * because an agent that is still running or got past the error does not need fixing first.
 */
export function failingGroups(groups: FeedGroup[]): FeedGroup[] {
  return groups.flatMap((g) => {
    const failed = g.traces - (g.recoveredTraces ?? 0) - (g.runningTraces ?? 0);
    if (g.resolved) return [g];
    return failed > 0 ? [{ ...g, traces: failed }] : [];
  });
}

/** The way into a problem: the failed run itself when there is only one, else the list of them. */
const openRuns = (g: FeedGroup, runs: (filters: Record<string, string>) => string, many: string) => (g.traces === 1 && g.sampleRunId
  ? { label: "Open the run", href: runs({ ...groupFilters(g), trace: g.sampleRunId }) }
  : { label: g.traces === 1 ? "Open the run" : many, href: runs(groupFilters(g)) });

/** The runs a problem counts. Failed runs only when others hit the same error, so the list matches the number. */
export function groupFilters(g: FeedGroup): Record<string, string> {
  return { errorGroup: g.id, ...(!g.resolved && (g.recoveredTraces || g.runningTraces) ? { failedOnly: "1" } : {}) };
}

/** What changed in a project since `since`: new, returning and fixed errors, prompt changes and cost or speed alerts. Rules over their limit come first, failures before cost and speed, however long ago they fired. */
export function buildFeed({ projectId, since, groups, versions, alerts, firing = [], firstVisit = false }: {
  projectId: string; since: number; groups: FeedGroup[]; versions: AgentVersions[]; alerts: FeedAlert[]; firing?: FiringRule[];
  /** With no stored visit, open problems from the whole window are listed even if last seen before `since`. */
  firstVisit?: boolean;
}): FeedItem[] {
  const items: FeedItem[] = [];
  const runs = (filters: Record<string, string>) => homeTracingHref(projectId, FEED_DAYS, filters);
  const older: FeedGroup[] = [];

  for (const g of groups) {
    const first = parseTime(g.firstSeen), last = parseTime(g.lastSeen);
    if (g.cameBack && last >= since) {
      items.push({ id: `back:${g.id}`, at: last, tone: "bad", title: `Came back: ${groupName(g)}`,
        detail: `You marked it fixed, but it showed up again. ${plural(g.traces, "run")} hit it in the last ${FEED_DAYS} days.`,
        actions: [openRuns(g, runs, "Open the runs")] });
    } else if (g.resolved) {
      const fixedAt = g.fixCheck ? parseTime(g.fixCheck.since) : NaN;
      if (g.fixCheck?.status === "fixed" && fixedAt >= since) {
        items.push({ id: `fixed:${g.id}`, at: fixedAt, tone: "good", title: `Your fix worked: ${groupName(g)}`,
          detail: `${plural(g.fixCheck.runsAfter, "run")} since you marked it fixed, none failed this way.`, actions: [] });
      }
    } else if (first >= since) {
      items.push({ id: `new:${g.id}`, at: first, tone: "bad", title: `New problem: ${groupName(g)}`,
        detail: `${sentence(g.message)} ${plural(g.traces, "run")} failed this way${g.users ? `, ${plural(g.users, "user")} hit` : ""}.`,
        actions: [openRuns(g, runs, `Open the ${plural(g.traces, "run")}`)] });
    } else if (last >= since || firstVisit) {
      older.push(g);
    }
  }
  // Older open problems: the three with the most failed runs (then users) each link to their own runs.
  const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
  const ranked = [...new Map(older.map((g) => [g.id, g])).values()]
    .sort((a, b) => count(b.traces) - count(a.traces) || count(b.users) - count(a.users) || parseTime(b.lastSeen) - parseTime(a.lastSeen));
  for (const g of ranked.slice(0, 3)) {
    const users = count(g.users);
    items.push({ id: `older:${g.id}`, at: parseTime(g.lastSeen), tone: "warn", title: `Still happening: ${groupName(g)}`,
      detail: `${sentence(g.message)} ${plural(count(g.traces), "run")} in the last ${FEED_DAYS} days${users ? `, ${plural(users, "user")} hit` : ""}.`,
      actions: [openRuns(g, runs, "Open the runs")] });
  }
  if (ranked.length > 3) {
    items.push({ id: "older", at: Math.max(...ranked.slice(3).map((g) => parseTime(g.lastSeen))), tone: "warn",
      title: `${ranked.length - 3} more older problem${ranked.length - 3 === 1 ? "" : "s"} still happening`,
      detail: ranked.slice(3, 6).map((g) => `${g.tool} (${plural(count(g.traces), "run")})`).join(", "),
      actions: [{ label: "Open failed runs", href: runs({ failedOnly: "1" }) }] });
  }

  for (const agent of versions) {
    for (const v of agent.versions) {
      const at = Date.parse(v.startedAt);
      const before = agent.versions.find((p) => p.number === v.number - 1);
      if (v.number < 2 || !(at >= since)) continue;
      const worse = before && (v.successRate < before.successRate - 0.02 || v.p50DurationMs > before.p50DurationMs * 1.2 || v.avgCostUsd > before.avgCostUsd * 1.2);
      const was = (current: string, then: string | undefined) => (before ? `${current} (was ${then})` : current);
      items.push({ id: `prompt:${agent.agent}:${v.id}`, at, tone: worse ? "warn" : "info", title: `Prompt v${v.number} of ${agent.agent} went out`,
        detail: `${plural(v.runs, "run")} since. ${was(`${pct(v.successRate)} succeeded`, before && pct(before.successRate))}, `
          + `${was(`half took under ${formatDuration(v.p50DurationMs)}`, before && formatDuration(before.p50DurationMs))}, `
          + `${was(`${formatCost(v.avgCostUsd)} per run`, before && formatCost(before.avgCostUsd))}.`,
        actions: [{ label: "Open its runs", href: runs({ traceName: agent.agent, version: v.id }) }] });
    }
  }

  for (const type of Object.keys(ALERT_TITLE)) {
    const hits = alerts.filter((a) => a.type === type && Date.parse(a.triggeredAt) >= since)
      .sort((a, b) => Date.parse(b.triggeredAt) - Date.parse(a.triggeredAt));
    if (!hits.length) continue;
    items.push({ id: `alert:${type}`, at: Date.parse(hits[0].triggeredAt), tone: "warn", title: ALERT_TITLE[type],
      detail: `${hits[0].message}${hits.length > 1 ? `. ${hits.length - 1} more like it.` : ""}`,
      actions: [{ label: "Open the run", href: attentionHref(projectId, hits[0].runId) }] });
  }

  items.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone] || b.at - a.at);
  const failure = (rule: FiringRule) => (rule.metric.startsWith("failed_") ? 0 : 1);
  return [...[...firing].sort((a, b) => failure(a) - failure(b)).map((rule): FeedItem => ({
    id: `rule:${rule.ruleId}`, at: Date.parse(rule.triggeredAt), tone: "bad", title: `${rule.metric === "cost_budget" ? "Over budget" : "Alert firing"}: ${rule.name}`, detail: rule.message,
    actions: [alertRunsLink(projectId, rule), { label: "See the alert", href: `/dashboard/${projectId}/alerts` }],
  })), ...items];
}

/** What Home says when nothing new came up. It is only all clear when no older problem is still open. */
export function calmLine(projectId: string, openProblems: number, capped = false) {
  if (!openProblems) return { heading: "All clear", title: "Nothing needs you right now", detail: "No open problems, and no alert needs you.", actions: [{ label: "Open Tracing", href: homeTracingHref(projectId, 1) }] };
  const one = openProblems === 1 && !capped;
  return { heading: "Nothing new", title: `${openProblems}${capped ? "+" : ""} older ${one ? "problem is" : "problems are"} still open`, detail: "Nothing new since you were last here, and no alert needs you.",
    actions: [{ label: one ? "Open the problem" : "Open the problems", href: homeTracingHref(projectId, FEED_DAYS, { panel: "errors" }) }] };
}

/** Where "since your last visit" starts: the stored visit, at most 7 days back; a day back on a first visit. */
export function feedSince(stored: string | null, now: number) {
  const value = Number(stored);
  const day = 86_400_000;
  if (!stored || !Number.isFinite(value) || value <= 0) return now - day;
  return Math.min(now, Math.max(now - FEED_DAYS * day, value));
}

/** True when no earlier visit is stored, so the feed shows a default day rather than "since your last visit". */
export function isFirstVisit(stored: string | null) {
  const value = Number(stored);
  return !stored || !Number.isFinite(value) || value <= 0;
}

/** Sums histogram buckets into the 24 hourly squares of the strip that starts at `windowStart`. */
export function hoursFromBuckets(buckets: { bucket: string; traces: number; errors: number }[], windowStart: number) {
  const hours = Array.from({ length: 24 }, (_, i) => ({ start: windowStart + i * 3_600_000, runs: 0, failed: 0 }));
  for (const b of buckets) {
    const slot = Math.floor((parseTime(b.bucket) - windowStart) / 3_600_000);
    if (slot < 0 || slot > 23) continue;
    hours[slot].runs += Number(b.traces);
    hours[slot].failed += Number(b.errors);
  }
  return hours;
}
