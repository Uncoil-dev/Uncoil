import { CLOUD_APP_PREFIXES, matchesPrefix } from "./cloud-app-paths.ts";

/**
 * How much analytics a page may run, once the visitor has accepted it:
 * - "full": public pages and the sample project. Every tag in the container.
 * - "counts": sign-up and setup pages, and free tools people paste text into.
 *   Page views and funnel events only, no screen recording.
 * - "none": pages that show a customer's runs, keys or account. No tag manager.
 */
export type AnalyticsScope = "full" | "counts" | "none";

const FULL = ["/demo"];
const COUNTS = ["/sign-in", "/sign-up", "/onboarding", "/pricing/checkout"];
// Rendered outside production only, with the real dashboard shell.
const PREVIEWS = ["/operations-preview", "/tracing-preview", "/uncoil-preview"];

/** App paths get "none" unless they are listed above, so a new app area starts out private. */
export function analyticsScope(pathname: string): AnalyticsScope {
  if (matchesPrefix(pathname, FULL)) return "full";
  if (matchesPrefix(pathname, COUNTS) || pathname.startsWith("/tools/")) return "counts";
  return matchesPrefix(pathname, [...CLOUD_APP_PREFIXES, ...PREVIEWS]) ? "none" : "full";
}
