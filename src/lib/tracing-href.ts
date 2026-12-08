import { parseDaysParam } from "./runs-url-params";

/**
 * Builds a Tracing link for a window of whole days, using Tracing's own query keys.
 * Tracing has no "1d" range, so a one-day window uses its 24-hour range.
 */
export function tracingHref(projectId: string, days: number, filters: Record<string, string> = {}) {
  const params = new URLSearchParams({ ...filters, range: days === 1 ? "24h" : `${days}d` });
  return `/dashboard/${projectId}/tracing?${params}`;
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
