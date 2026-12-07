/** What one regional health probe checks, mirrored from the `/api/health/region` route. */
export const PROBE_CHECKS = [
  { key: "convex", name: "App data", body: "The app database answers its own health call and reports the same region.", kind: "Live check" },
  { key: "tinybird", name: "Trace queries", body: "The telemetry store answers a query, so the dashboard can read runs and spans.", kind: "Live check" },
  { key: "redis", name: "Cache", body: "The cache between the telemetry store and the dashboard answers.", kind: "Live check" },
  { key: "inngest", name: "Event pipeline", body: "The ingest queue is configured. This is a configuration check, not a live round trip.", kind: "Configuration only" },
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
