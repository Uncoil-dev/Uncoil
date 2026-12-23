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

/** Paths under CLOUD_APP_PREFIXES get "none" unless they are listed above. A new app area has to be added there to be served by the cloud host. */
export function analyticsScope(pathname: string): AnalyticsScope {
  if (matchesPrefix(pathname, FULL)) return "full";
  if (matchesPrefix(pathname, COUNTS) || pathname.startsWith("/tools/")) return "counts";
  return matchesPrefix(pathname, [...CLOUD_APP_PREFIXES, ...PREVIEWS]) ? "none" : "full";
}

/** Campaign tags that sign-up counts are grouped by. */
const CAMPAIGN = /^(utm_\w+|gclid|gbraid|wbraid|ref|intent)$/;

/**
 * An address on our own site with everything that could come from a customer's
 * project taken out: ids and searches inside the app, and return addresses such as
 * "/cloud?next=/dashboard/...". Other text and other sites' addresses are returned as is.
 */
export function cleanAddress(value: string, page: Pick<Location, "hostname" | "origin">): string {
  const isPath = value.startsWith("/");
  if (!isPath && !/^https?:\/\//.test(value)) return value;
  let url: URL;
  try { url = new URL(value, page.origin); } catch { return value; }
  if (url.hostname !== page.hostname && !/(^|\.)uncoil\.dev$/.test(url.hostname)) return value;
  const scope = analyticsScope(url.pathname);
  if (scope === "none") return isPath ? `/${url.pathname.split("/")[1]}` : `${url.origin}/${url.pathname.split("/")[1]}`;
  const removed = [...url.searchParams].filter(([name, text]) => (scope === "counts" ? !CAMPAIGN.test(name) : pointsIntoApp(text, page)));
  if (!removed.length && (scope === "full" || !url.hash)) return value;
  for (const [name] of removed) url.searchParams.delete(name);
  if (scope === "counts") url.hash = "";
  return `${isPath ? "" : url.origin}${url.pathname}${url.search}${url.hash}`;
}

function pointsIntoApp(text: string, page: Pick<Location, "hostname" | "origin">): boolean {
  if (cleanAddress(text, page) !== text) return true;
  return text.startsWith("/") && analyticsScope(text.split(/[?#]/)[0]) === "none";
}
