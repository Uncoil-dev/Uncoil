export type HubRun = {
  status: string;
  createdAt?: string;
  startedAt: string;
  lastSpanAt?: string;
  totalCostUsd: number;
  unknownCostSteps?: number;
  testTrace?: boolean;
  finishedAt?: string;
  spanCount?: number;
  primaryModel?: string;
  environment?: string;
};

/** One square of the 24-hour strip: the hour starting at `start` (epoch ms). */
export type HubHour = { start: number; runs: number; failed: number };

export type HubProjectSummary = {
  runs24h: number;
  cost24h: number;
  failed24h: number;
  monthCost: number;
  /** Steps in the strip and this month whose cost is unknown, so the cost beside them is only the known part. */
  unknownCost24h?: number;
  monthUnknownCost?: number;
  lastActivityAt: string | null;
  hours: HubHour[];
  /** Runs in the 24 hours before the strip, to show which way the day is going. */
  prevRuns24h: number;
  /** Median time from start to finish of the runs in the strip that finished; null when none did. */
  medianMs24h: number | null;
  monthSpans: number;
  /** Most used models this month, by runs, busiest first (at most three). */
  models: { name: string; runs: number }[];
  /** Environments seen this month, busiest first (at most three). */
  environments: string[];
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

const top = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
const bump = (counts: Map<string, number>, key: string | undefined) => { if (key) counts.set(key, (counts.get(key) ?? 0) + 1); };

/** Steps in these runs whose cost is unknown, so the runs' cost is only the known part. */
export const unknownCostSteps = (runs: HubRun[]) => runs.reduce((sum, run) => sum + (run.unknownCostSteps ?? 0), 0);

/** Last-24-hours and this-month totals for one project, plus one count per hour; test traces are left out. */
export function summarizeHubRuns(runs: HubRun[], now: number): HubProjectSummary {
  const windowStart = hubWindowStart(now);
  const monthStart = startOfUtcMonth(now);
  const hours: HubHour[] = Array.from({ length: 24 }, (_, i) => ({ start: windowStart + i * HOUR, runs: 0, failed: 0 }));
  let runs24h = 0, cost24h = 0, failed24h = 0, monthCost = 0, prevRuns24h = 0, monthSpans = 0, unknownCost24h = 0, monthUnknownCost = 0;
  let lastActivityAt: string | null = null;
  const durations: number[] = [];
  const models = new Map<string, number>();
  const environments = new Map<string, number>();
  for (const run of runs) {
    const stamp = run.createdAt ?? run.startedAt;
    const active = run.lastSpanAt ?? stamp;
    if (!lastActivityAt || active > lastActivityAt) lastActivityAt = active;
    if (run.testTrace) continue;
    if (stamp >= monthStart) {
      monthCost += run.totalCostUsd;
      monthUnknownCost += run.unknownCostSteps ?? 0;
      monthSpans += run.spanCount ?? 0;
      bump(models, run.primaryModel);
      bump(environments, run.environment);
    }
    const slot = Math.floor((Date.parse(stamp) - windowStart) / HOUR);
    if (slot >= -24 && slot < 0) prevRuns24h += 1;
    if (slot < 0 || slot > 23) continue;
    if (run.finishedAt) durations.push(Date.parse(run.finishedAt) - Date.parse(run.startedAt));
    const failed = run.status === "failed";
    runs24h += 1;
    cost24h += run.totalCostUsd;
    unknownCost24h += run.unknownCostSteps ?? 0;
    hours[slot].runs += 1;
    if (failed) { failed24h += 1; hours[slot].failed += 1; }
  }
  durations.sort((a, b) => a - b);
  const mid = durations.length >> 1;
  const medianMs24h = durations.length ? (durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2) : null;
  return {
    runs24h, cost24h, unknownCost24h, failed24h, monthCost, monthUnknownCost, lastActivityAt, hours, prevRuns24h, medianMs24h, monthSpans,
    models: top(models).map(([name, runs]) => ({ name, runs })),
    environments: top(environments).map(([name]) => name),
  };
}
