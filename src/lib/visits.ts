import { hasCurrentConsent, readConsent } from "./consent.ts";
import { UNCOIL_REGIONS } from "./regions.ts";

/**
 * Daily totals of opened pages. The browser sends a kind of page and a site name, nothing else: no id,
 * no address, no cookie. Nothing is written on the visitor's device.
 */
export const VISIT_PAGES = ["homepage", "pricing", "docs", "blog", "other", "demo", "sign-up", "checkout"] as const;
export type VisitPage = (typeof VISIT_PAGES)[number];

/** Only these sites count, so previews, local copies and self-hosted ones send nothing. */
const COUNTED_ORIGINS = ["https://www.uncoil.dev", UNCOIL_REGIONS.eu.origin];
const VISIT_ENDPOINT = `${UNCOIL_REGIONS.eu.origin}/api/visit`;

/** Source of a page opened from another page of ours. All other sources are arrivals. */
export const OWN_SITE = "uncoil.dev";
/** No site name: typed, bookmarked, or opened from an app that does not say where it came from. */
export const NO_SOURCE = "unknown";

/** Set for people who opened the admin page, in their own browser only. Their visits are left out. */
export const OWN_VISIT_COOKIE = "uncoil_own_visit";

/** The app itself is left out: only its sign-up, checkout and demo pages are counted. */
const CLOUD_PAGES: [prefix: string, page: VisitPage][] = [["/sign-up", "sign-up"], ["/pricing/checkout", "checkout"], ["/demo", "demo"]];
const SITE_PAGES: [prefix: string, page: VisitPage][] = [["/pricing", "pricing"], ["/docs", "docs"], ["/blog", "blog"]];

export function visitPage(origin: string, address: string): VisitPage | null {
  if (!COUNTED_ORIGINS.includes(origin)) return null;
  const path = address.replace(/^\/(no|de)(?=\/|$)/, "") || "/";
  const match = (pages: typeof SITE_PAGES) => pages.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))?.[1];
  if (origin === UNCOIL_REGIONS.eu.origin) return match(CLOUD_PAGES) ?? null;
  return path === "/" ? "homepage" : match(SITE_PAGES) ?? "other";
}

/** Names in `utm_source` that stand for a site. Any other value is ignored, since it could be anything. */
const TAGGED = new Map(Object.entries({
  reddit: "reddit.com", x: "x.com", twitter: "x.com", hackernews: "ycombinator.com", hn: "ycombinator.com",
  linkedin: "linkedin.com", github: "github.com", producthunt: "producthunt.com", "chatgpt.com": "chatgpt.com",
}));
const SAME_SITE = new Map(Object.entries({
  "com.reddit.frontpage": "reddit.com", "redd.it": "reddit.com", "t.co": "x.com", "twitter.com": "x.com", "lnkd.in": "linkedin.com",
}));

/** Second levels that people register names under, as in "bbc.co.uk". */
const SHARED_LEVELS = ["co", "com", "org", "net", "gov", "ac", "edu"];

/** "https://old.reddit.com/r/x?y" becomes "reddit.com". Subdomains go, because they can name a company or a person. */
export function siteName(host: string): string {
  const name = host.toLowerCase().replace(/\.$/, "");
  const known = SAME_SITE.get(name);
  if (known) return known;
  if (name.length > 100 || !/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(name)) return "other";
  const labels = name.split(".");
  const site = labels.slice(labels.length > 2 && SHARED_LEVELS.includes(labels.at(-2)!) && labels.at(-1)!.length === 2 ? -3 : -2).join(".");
  return SAME_SITE.get(site) ?? site;
}

export function visitSource(referrer: string, search: string): string {
  let host = "";
  try { host = new URL(referrer).hostname; } catch { /* no referrer */ }
  const site = host && siteName(host);
  if (site === OWN_SITE) return OWN_SITE;
  return TAGGED.get(new URLSearchParams(search).get("utm_source")?.toLowerCase() ?? "") ?? (site || NO_SOURCE);
}

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|uptime|scan|fetch|python|curl|wget|axios|okhttp|java\/|go-http/i;
/** A missing browser name counts as a bot. */
export const isBot = (userAgent: string | null) => !userAgent || BOT.test(userAgent);

export const MAX_VISIT_LENGTH = 300;

/** Checks what a browser sent. Anyone can post here, so only known pages and plain site names pass. */
export function parseVisit(text: string): { page: VisitPage; source: string } | null {
  if (text.length > MAX_VISIT_LENGTH) return null;
  try {
    const { page, source } = JSON.parse(text) as { page?: unknown; source?: unknown };
    if (typeof source !== "string" || !VISIT_PAGES.includes(page as VisitPage)) return null;
    return { page: page as VisitPage, source: source === NO_SOURCE ? NO_SOURCE : siteName(source) };
  } catch { return null; }
}

/** Counts the open page. `first` is false when the visitor moved here inside this document. Never throws. */
export function sendVisit(win: Window, first: boolean): void {
  try {
    const { location, navigator, document } = win;
    const page = visitPage(location.origin, location.pathname);
    if (!page || win.self !== win.top || navigator.webdriver) return;
    // "Only necessary" in the consent banner also stops this count.
    if (hasCurrentConsent() && !readConsent().analytics) return;
    if (document.cookie.includes(`${OWN_VISIT_COOKIE}=`)) return;
    const [load] = win.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    // A reload keeps the first referrer, so it would count the same arrival again.
    if (first && (load?.type === "reload" || load?.type === "back_forward")) return;
    const source = first ? visitSource(document.referrer, location.search) : OWN_SITE;
    void win.fetch(VISIT_ENDPOINT, {
      method: "POST", mode: "no-cors", credentials: "omit", keepalive: true, priority: "low",
      // Without this, a count from our own cloud pages would carry their full address in a header.
      referrerPolicy: "strict-origin", body: JSON.stringify({ page, source }),
    }).catch(() => {});
  } catch { /* A lost count is fine, a broken page is not. */ }
}

export type VisitDay = { day: string; pages: Partial<Record<VisitPage, number>>; sources: Record<string, number> };

/** Turns one day's stored fields ("page|source") into totals per page and arrivals per site. */
export function visitDay(day: string, fields: Record<string, string>): VisitDay {
  const result: VisitDay = { day, pages: {}, sources: {} };
  for (const [field, value] of Object.entries(fields)) {
    const [page, source] = field.split("|") as [VisitPage, string];
    const count = Number(value);
    result.pages[page] = (result.pages[page] ?? 0) + count;
    if (source !== OWN_SITE) result.sources[source] = (result.sources[source] ?? 0) + count;
  }
  return result;
}
