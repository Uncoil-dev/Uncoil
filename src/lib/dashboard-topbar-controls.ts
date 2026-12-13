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

/** Account-wide pages that share the /dashboard/<segment> shape with a project id but have no project data to filter. */
const ACCOUNT_PAGES = new Set(["account", "projects", "organizations", "organization-settings", "members", "manage", "settings"]);

/** Which top bar controls apply to a dashboard path; setup and settings pages have no time range. */
export function topbarControlsFor(pathname: string): { range: boolean; environment: boolean; filters: boolean } {
  const segments = pathname.split("/").filter(Boolean);
  const isOverview = segments[0] === "dashboard" && segments.length === 2 && !ACCOUNT_PAGES.has(segments[1]);
  const section = segments[2];
  const showData = isOverview || (section !== undefined && DATA_SECTIONS.has(section));
  return { range: showData, environment: showData, filters: isOverview };
}
