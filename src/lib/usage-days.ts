import { toCsv } from "../components/dashboard/tracing/format";

export type DayUsage = { day: string; spans: number; runs: number };

/** One row per UTC day from the start of the month through today, so quiet days show as zero. */
export function bucketDailyUsage(runs: { createdAt?: string; spanCount: number }[], now: Date): DayUsage[] {
  const days = new Map<string, DayUsage>();
  for (let d = 1; d <= now.getUTCDate(); d++) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), d)).toISOString().slice(0, 10);
    days.set(day, { day, spans: 0, runs: 0 });
  }
  for (const run of runs) {
    const row = run.createdAt ? days.get(run.createdAt.slice(0, 10)) : undefined;
    if (!row) continue;
    row.spans += run.spanCount;
    row.runs += 1;
  }
  return [...days.values()];
}

export function usageCsv(days: DayUsage[]) {
  return toCsv(["date_utc", "runs", "spans"], days.map((d) => [d.day, d.runs, d.spans]));
}
