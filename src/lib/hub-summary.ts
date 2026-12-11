export type HubRun = {
  status: string;
  createdAt?: string;
  startedAt: string;
  lastSpanAt?: string;
  totalCostUsd: number;
  testTrace?: boolean;
};

export type HubProjectSummary = {
  runsToday: number;
  costToday: number;
  failedToday: number;
  monthCost: number;
  lastActivityAt: string | null;
};

/** Start of the UTC day containing `now`, as an ISO string comparable with run timestamps. */
export function startOfUtcDay(now: number) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
}

/** Start of the UTC month containing `now`. */
export function startOfUtcMonth(now: number) {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

/** Today and this-month totals for one project from its runs since the start of the month; test traces are left out of counts. */
export function summarizeHubRuns(runs: HubRun[], now: number): HubProjectSummary {
  const dayStart = startOfUtcDay(now);
  let runsToday = 0, costToday = 0, failedToday = 0, monthCost = 0;
  let lastActivityAt: string | null = null;
  for (const run of runs) {
    const stamp = run.createdAt ?? run.startedAt;
    const active = run.lastSpanAt ?? stamp;
    if (!lastActivityAt || active > lastActivityAt) lastActivityAt = active;
    if (run.testTrace) continue;
    monthCost += run.totalCostUsd;
    if (stamp >= dayStart) {
      runsToday += 1;
      costToday += run.totalCostUsd;
      if (run.status === "failed") failedToday += 1;
    }
  }
  return { runsToday, costToday, failedToday, monthCost, lastActivityAt };
}

/** Where "pick up where you left off" goes: the remembered project if the account still has it. */
export function resumeProjectId(projectIds: readonly string[], stored: string | null) {
  return stored && projectIds.includes(stored) ? stored : null;
}
