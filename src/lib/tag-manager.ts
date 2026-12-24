import { analyticsScope, cleanAddress, type AnalyticsScope } from "./analytics-scope.ts";

/** Tag types that can run a screen recorder or send to anyone but Google. */
const OTHER_TAGS = ["customScripts", "customPixels", "nonGoogleScripts", "nonGoogleIframes", "nonGooglePixels", "sandboxedScripts"];

/**
 * Google's automatic tracking (forms, address changes, links, downloads, scrolling,
 * site search, video, contact details). It reads addresses and page fields by itself
 * and ignores the clean address set below. The first page view and named events don't need it.
 */
const AUTOMATIC_TRACKING = ["ogt_auto_events", "ogt_1p_data_v2", "ccd_em_form", "ccd_em_page_view", "ccd_em_outbound_click", "ccd_em_download", "ccd_em_scroll", "ccd_em_site_search", "ccd_em_video"];

/** What a "counts" page keeps out of the container. */
export const BLOCKED_TAG_TYPES = [...OTHER_TAGS, ...AUTOMATIC_TRACKING];

const STRICTNESS: Record<AnalyticsScope, number> = { full: 0, counts: 1, none: 2 };

export type TagManagerWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  clarity?: (...args: unknown[]) => void;
  /** Scope of the loaded container; missing while none is loaded. */
  uncoilTagManagerScope?: AnalyticsScope;
  /** Set once an app page was open, or about to open, in this document. */
  uncoilSawPrivatePage?: boolean;
  uncoilSentCleanAddress?: boolean;
};

const isStricter = (scope: AnalyticsScope, loaded: AnalyticsScope) => STRICTNESS[scope] > STRICTNESS[loaded];

/** The scope of an address, lowered from "full" when the address, the referrer or an earlier page in this document leads into the app. */
function scopeOf(win: TagManagerWindow, href: string): AnalyticsScope {
  const scope = analyticsScope(new URL(href).pathname);
  if (scope !== "full" || win.uncoilSawPrivatePage) return scope === "full" ? "counts" : scope;
  return [href, win.document.referrer].every((address) => cleanAddress(address, win.location) === address) ? "full" : "counts";
}

/** Google tags report the page address by themselves, so they are given the clean one when it differs. */
function setPageAddress(win: TagManagerWindow) {
  const page_location = cleanAddress(win.location.href, win.location);
  const page_referrer = cleanAddress(win.document.referrer, win.location);
  if (!win.uncoilSentCleanAddress && page_location === win.location.href && page_referrer === win.document.referrer) return;
  win.uncoilSentCleanAddress = true;
  win.gtag?.("set", { page_location, page_referrer });
}

/**
 * A container cannot be unloaded, and its tags follow address changes. A move to a
 * page that allows less stops any recording and becomes a full page load, so the
 * loaded tags never see the new address or its content.
 */
function guardMoves(win: TagManagerWindow, loaded: AnalyticsScope) {
  let leaving = false;
  const leave = () => {
    win.clarity?.("stop");
    // The new page may already be on screen, so PostHog limits itself from here too.
    win.uncoilSawPrivatePage = true;
    leaving = true;
  };
  for (const method of ["pushState", "replaceState"] as const) {
    const original = win.history[method];
    win.history[method] = function (this: History, state: unknown, unused: string, address?: string | URL | null) {
      const next = new URL(address ?? "", win.location.href);
      const stricter = isStricter(scopeOf(win, next.href), loaded);
      // The new page can already be on screen and tidy up the address, which is still the old page's. The load goes on.
      if (leaving && method === "replaceState" && (!stricter || next.pathname === win.location.pathname)) return;
      // A run opened on that new page is added to the old page's address too, where the tags would read its id.
      // A clicked link comes from the Next.js router, which marks its state with __NA, and is followed.
      if (leaving && next.pathname === win.location.pathname && !(state as { __NA?: boolean } | null)?.__NA) return;
      if (stricter) {
        // A redirect right after a move continues that move, so it keeps the page being left in the history.
        const load = method === "pushState" || leaving ? "assign" : "replace";
        leave();
        win.location[load](next.href);
        return;
      }
      leaving = false;
      original.call(this, state, unused, address);
      setPageAddress(win);
    };
  }
  // Back and forward change the address first. This listener is added before the container's, so theirs never run.
  win.addEventListener("popstate", (event) => {
    if (!isStricter(scopeOf(win, win.location.href), loaded)) {
      leaving = false;
      setPageAddress(win);
      return;
    }
    event.stopImmediatePropagation();
    leave();
    win.location.reload();
  }, true);
  // Back can restore this document as it was when it was left, with the next page on screen. Start it afresh.
  win.addEventListener("pageshow", (event) => {
    if (event.persisted && leaving) win.location.reload();
  });
}

function loadTagManager(win: TagManagerWindow, containerId: string) {
  const scope = scopeOf(win, win.location.href);
  if (scope === "none" || win.uncoilTagManagerScope) return;
  win.uncoilTagManagerScope = scope;
  guardMoves(win, scope);
  const layer = (win.dataLayer ??= []);
  const waiting = layer.splice(0);
  // First in line, so both apply to events that were queued before the container loaded.
  if (scope === "counts") layer.push({ "gtm.blocklist": BLOCKED_TAG_TYPES });
  setPageAddress(win);
  layer.push(...waiting);
  layer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const script = win.document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${containerId}`;
  win.document.head.appendChild(script);
}

/**
 * Runs on every page change. Loads the container once the browser is idle, with as
 * much of it as the page allows. Returns a cleanup that cancels a load that has not started.
 */
export function followPage(win: TagManagerWindow, containerId: string): () => void {
  const scope = scopeOf(win, win.location.href);
  if (scope === "none") win.uncoilSawPrivatePage = true;
  if (scope === "none" || win.uncoilTagManagerScope) return () => {};

  let cancelled = false;
  const load = () => { if (!cancelled) loadTagManager(win, containerId); };
  const whenIdle = () => {
    if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(load);
    else win.setTimeout(load, 1);
  };
  if (win.document.readyState === "complete") whenIdle();
  else win.addEventListener("load", whenIdle, { once: true });
  return () => { cancelled = true; };
}
