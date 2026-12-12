export type HubRun = {
  status: string;
  createdAt?: string;
  startedAt: string;
  lastSpanAt?: string;
  totalCostUsd: number;
  testTrace?: boolean;
};

/** One square of the 24-hour strip: the hour starting at `start` (epoch ms). */
export type HubHour = { start: number; runs: number; failed: number };

export type HubProjectSummary = {
  runs24h: number;
  cost24h: number;
  failed24h: number;
  monthCost: number;
  lastActivityAt: string | null;
  hours: HubHour[];
};

const HOUR = 3_600_000;

/** Start of the first hour in the 24-hour strip that ends with the hour containing `now`. */
export function hubWindowStart(now: number) {
  return Math.floor(now / HOUR) * HOUR - 23 * HOUR;
}

/** Start of the UTC month containing `now`. */
export function startOfUtcMonth(now: number) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

/** Last-24-hours and this-month totals for one project, plus one count per hour; test traces are left out. */
export function summarizeHubRuns(runs: HubRun[], now: number): HubProjectSummary {
  const windowStart = hubWindowStart(now);
  const monthStart = startOfUtcMonth(now);
  const hours: HubHour[] = Array.from({ length: 24 }, (_, i) => ({ start: windowStart + i * HOUR, runs: 0, failed: 0 }));
  let runs24h = 0, cost24h = 0, failed24h = 0, monthCost = 0;
  let lastActivityAt: string | null = null;
  for (const run of runs) {
    const stamp = run.createdAt ?? run.startedAt;
    const active = run.lastSpanAt ?? stamp;
    if (!lastActivityAt || active > lastActivityAt) lastActivityAt = active;
    if (run.testTrace) continue;
    if (stamp >= monthStart) monthCost += run.totalCostUsd;
    const slot = Math.floor((Date.parse(stamp) - windowStart) / HOUR);
    if (slot < 0 || slot > 23) continue;
    const failed = run.status === "failed";
    runs24h += 1;
    cost24h += run.totalCostUsd;
    hours[slot].runs += 1;
    if (failed) { failed24h += 1; hours[slot].failed += 1; }
  }
  return { runs24h, cost24h, failed24h, monthCost, lastActivityAt, hours };
}

/** Where "pick up where you left off" goes: the remembered project if the account still has it. */
export function resumeProjectId(projectIds: readonly string[], stored: string | null) {
  return stored && projectIds.includes(stored) ? stored : null;
}

export type HubSort = "active" | "name" | "failed";
export const HUB_SORTS: { id: HubSort; name: string }[] = [
  { id: "active", name: "Last active" },
  { id: "failed", name: "Most failed" },
  { id: "name", name: "Name" },
];

/** Projects whose name contains `query`, in the picked order; projects still loading their numbers sort last. */
export function sortHubProjects<P extends { _id: string; name: string }>(
  projects: P[], query: string, sort: HubSort, summaries: Map<string, HubProjectSummary>,
): P[] {
  const needle = query.trim().toLowerCase();
  const shown = needle ? projects.filter((p) => p.name.toLowerCase().includes(needle)) : [...projects];
  const byName = (a: P, b: P) => a.name.localeCompare(b.name);
  if (sort === "name") return shown.sort(byName);
  if (sort === "failed") return shown.sort((a, b) => (summaries.get(b._id)?.failed24h ?? -1) - (summaries.get(a._id)?.failed24h ?? -1) || byName(a, b));
  return shown.sort((a, b) => (summaries.get(b._id)?.lastActivityAt ?? "").localeCompare(summaries.get(a._id)?.lastActivityAt ?? "") || byName(a, b));
}
