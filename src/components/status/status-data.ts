/** What one regional health probe checks, mirrored from the `/api/health/region` route. */
export const PROBE_CHECKS = [
  { key: "convex", name: "App data", body: "The app database answers its own health call and reports the same region.", kind: "Live check" },
  { key: "tinybird", label: "clickhouse", name: "Trace queries", body: "The telemetry store answers a query, so the dashboard can read runs and spans.", kind: "Live check" },
  { key: "redis", name: "Cache", body: "The cache between the telemetry store and the dashboard answers.", kind: "Live check" },
  { key: "inngest", name: "Background jobs", body: "Every scheduled job (alerts, labels, retention, error digest) finished a run within its window.", kind: "Live check" },
] as const;

/** Time the route gives each live check before it counts as failed, and the browser's own limit. */
export const CHECK_DEADLINE_SECONDS = 4.5;
export const BROWSER_LIMIT_SECONDS = 5;

/** Surfaces we watch by hand until monitors are connected. */
export const MANUAL_SURFACES = [
  { name: "Dashboard + authentication", owner: "Application" },
  { name: "Telemetry ingestion", owner: "Ingest" },
  { name: "Trace + analytics queries", owner: "Data" },
  { name: "Notifications + runtime policies", owner: "Operations" },
] as const;

export const REPORT_FIELDS = [
  { label: "Subject", value: "Service incident" },
  { label: "What broke", value: "The page, API or SDK call that misbehaved." },
  { label: "When", value: "A rough start and end time is enough." },
] as const;

export type CheckKey = (typeof PROBE_CHECKS)[number]["key"];
/** One check as the probe reported it: passed or not, and how long it took when it was a live call. */
export type CheckResult = { ok: boolean; ms: number | null };

/**
 * Read each check's own result out of a region probe's answer. A check the answer does not name,
 * or names in a shape we do not know, is left out, so the board never shows a pass it was not sent.
 */
export function readProbeChecks(body: unknown): Partial<Record<CheckKey, CheckResult>> {
  const deps = (body as { dependencies?: unknown } | null)?.dependencies;
  if (typeof deps !== "object" || deps === null) return {};
  const out: Partial<Record<CheckKey, CheckResult>> = {};
  for (const { key } of PROBE_CHECKS) {
    const d = (deps as Record<string, unknown>)[key] as { ok?: unknown; latencyMs?: unknown } | undefined;
    if (typeof d?.ok !== "boolean") continue;
    out[key] = { ok: d.ok, ms: typeof d.latencyMs === "number" ? Math.round(d.latencyMs) : null };
  }
  return out;
}
