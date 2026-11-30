const DATA_SECTIONS = new Set([
  "tracing",
  "runs",
  "search",
  "costs",
  "sessions",
  "users",
  "steps",
  "traces",
  "scores",
  "operations",
]);

/** Which top bar controls apply to a dashboard path; setup and settings pages have no time range. */
export function topbarControlsFor(pathname: string): { range: boolean; environment: boolean; filters: boolean } {
  const segments = pathname.split("/").filter(Boolean);
  const isOverview = segments[0] === "dashboard" && segments.length === 2;
  const section = segments[2];
  const showData = isOverview || (section !== undefined && DATA_SECTIONS.has(section));
  return { range: showData, environment: showData, filters: isOverview };
}

export const RUNS_WINDOW_DAYS = [1, 7, 30, 90] as const;
export const DEFAULT_RUNS_WINDOW_DAYS = 30;

/** Normalises the `days` URL param to one of the offered windows, falling back to 30 for missing or unsupported values. */
export function parseRunsWindowDays(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  return (RUNS_WINDOW_DAYS as readonly number[]).includes(Number(trimmed)) && trimmed !== ""
    ? String(Number(trimmed))
    : String(DEFAULT_RUNS_WINDOW_DAYS);
}

/** ISO timestamp for the start of a window of `days` days ending at `now`. */
export function runsWindowStartIso(days: string, now: number = Date.now()): string {
  return new Date(now - Number(parseRunsWindowDays(days)) * 86400000).toISOString();
}
