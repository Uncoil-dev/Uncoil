import { getStrings, setStringOnce, setStrings } from "@/lib/redis-cache";

/**
 * Scheduled background jobs and how often each one runs. A job that has not finished within its
 * window counts as stalled. The window is one interval plus slack (at most two hours), so a
 * five-minute job is stalled after 15 minutes and a daily job after about 26 hours.
 */
export const WATCHED_JOBS = [
  { id: "label-runs-sweep", everyMinutes: 5 },
  { id: "error-came-back", everyMinutes: 10 },
  { id: "crash-digest", everyMinutes: 60 },
  { id: "daily-retention", everyMinutes: 24 * 60 },
  { id: "daily-topic-maps", everyMinutes: 24 * 60 },
] as const;

export type WatchedJobId = (typeof WATCHED_JOBS)[number]["id"];

const LAST_RUN_PREFIX = "jobs:last:";
const WATCH_SINCE_KEY = "jobs:watch-since";
const LAST_RUN_TTL_SECONDS = 8 * 24 * 60 * 60;

export function staleAfterMs(everyMinutes: number) {
  return (everyMinutes + Math.min(everyMinutes, 120) + 5) * 60_000;
}

export type JobHealth = { ok: boolean; stalled: WatchedJobId[]; lastRunAgeS: Record<WatchedJobId, number | null> };

/**
 * Which watched jobs are stalled. A job with no recorded run only counts once watching has gone on
 * longer than its window, so a fresh deploy or an emptied Redis does not raise a false alarm, while
 * a job that was never registered still shows up.
 */
export function judgeJobs(now: number, watchSince: number | null, lastRuns: Partial<Record<WatchedJobId, number | null>>): JobHealth {
  const stalled: WatchedJobId[] = [];
  const lastRunAgeS = {} as Record<WatchedJobId, number | null>;
  for (const { id, everyMinutes } of WATCHED_JOBS) {
    const last = lastRuns[id] ?? null;
    lastRunAgeS[id] = last === null ? null : Math.max(0, Math.round((now - last) / 1000));
    const quietSince = last ?? watchSince;
    if (quietSince !== null && now - quietSince > staleAfterMs(everyMinutes)) stalled.push(id);
  }
  return { ok: stalled.length === 0, stalled, lastRunAgeS };
}

/**
 * Records that a scheduled job finished its work. Call it as the last line before the handler returns,
 * after every step. Inngest may run that line more than once for one run (when it falls back from
 * running steps inline), which only writes the same stamp again. Runs that skip their work (a missing
 * secret) return earlier and are not recorded, so they read as stalled. Never throws: a missing stamp
 * must not fail the job.
 */
export async function recordJobRun(id: WatchedJobId, now = Date.now()) {
  await setStrings([[LAST_RUN_PREFIX + id, String(now)]], LAST_RUN_TTL_SECONDS);
}

const toMs = (value: string | null) => {
  const n = value === null ? NaN : Number(value);
  return Number.isFinite(n) ? n : null;
};

/** Reads the stamps from Redis and judges them. The first read starts the watch window. */
export async function readJobHealth(now = Date.now()): Promise<JobHealth> {
  const watchSince = toMs(await setStringOnce(WATCH_SINCE_KEY, String(now)));
  const values = await getStrings(WATCHED_JOBS.map(({ id }) => LAST_RUN_PREFIX + id));
  const lastRuns = Object.fromEntries(WATCHED_JOBS.map(({ id }, i) => [id, toMs(values[i] ?? null)]));
  return judgeJobs(now, watchSince, lastRuns);
}
