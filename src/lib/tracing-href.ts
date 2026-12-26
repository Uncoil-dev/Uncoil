import { parseDaysParam } from "./runs-url-params";

/**
 * Builds a Tracing link for a window of whole days, using Tracing's own query keys.
 * Tracing has no "1d" range, so a one-day window uses its 24-hour range.
 */
export function tracingHref(projectId: string, days: number, filters: Record<string, string> = {}) {
  const params = new URLSearchParams({ ...filters, range: days === 1 ? "24h" : `${days}d` });
  return `/dashboard/${projectId}/tracing?${params}`;
}

/**
 * A Tracing link from Home. Home counts every environment, so the link opens all of them rather than the one
 * last picked on Tracing, and the list holds the runs the number counted.
 */
export function homeTracingHref(projectId: string, days: number, filters: Record<string, string> = {}) {
  return tracingHref(projectId, days, { ...filters, environment: "all" });
}

/** Runs-table sort views and the Tracing sort column that answers the same question server-side. */
const RUNS_SORT_TO_TRACING: Record<string, string> = { cost: "cost", duration: "latency", spans: "steps" };

/**
 * The runs table sorts only the runs it has loaded, so a "most expensive" view can miss older runs.
 * This links to Tracing with the same sort over every run in the window, or null for newest first.
 */
export function runsSortTracingHref(projectId: string, sort: string, days: string) {
  const tracingSort = RUNS_SORT_TO_TRACING[sort];
  if (!tracingSort) return null;
  return tracingHref(projectId, parseDaysParam(days), { sort: tracingSort, dir: "desc" });
}

/**
 * Links a clicked chart day to Tracing, limited to that UTC day (and to failed runs when asked).
 * Returns null when the bucket is not a YYYY-MM-DD day.
 */
export function bucketToRunsHref(projectId: string, day: string | undefined, filters: Record<string, string> = {}) {
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return null;
  const from = Date.parse(`${day.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(from)) return null;
  const params = new URLSearchParams({ ...filters, from: String(from), to: String(from + 86_400_000 - 1) });
  return `/dashboard/${projectId}/tracing?${params}`;
}
