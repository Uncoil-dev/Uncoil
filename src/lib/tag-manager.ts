import { analyticsScope, cleanAddress, type AnalyticsScope } from "./analytics-scope.ts";

/** Tag types that can run a screen recorder or send to anyone but Google. */
export const BLOCKED_TAG_TYPES = ["customScripts", "customPixels", "nonGoogleScripts", "nonGoogleIframes", "nonGooglePixels", "sandboxedScripts"];

const STRICTNESS: Record<AnalyticsScope, number> = { full: 0, counts: 1, none: 2 };

export type TagManagerWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  clarity?: (...args: unknown[]) => void;
  /** Scope of the loaded container; missing while none is loaded. */
  uncoilTagManagerScope?: AnalyticsScope;
  uncoilSawPrivatePage?: boolean;
  uncoilSentCleanAddress?: boolean;
};

const isStricter = (scope: AnalyticsScope, loaded: AnalyticsScope) => STRICTNESS[scope] > STRICTNESS[loaded];

/** The page's own scope, lowered to "counts" when its address, its referrer or an earlier page in this tab's document leads into the app. */
function currentScope(win: TagManagerWindow): AnalyticsScope {
  const scope = analyticsScope(win.location.pathname);
  if (scope === "none") win.uncoilSawPrivatePage = true;
  if (scope !== "full") return scope;
  const clean = [win.location.href, win.document.referrer].every((address) => cleanAddress(address, win.location) === address);
  return clean && !win.uncoilSawPrivatePage ? "full" : "counts";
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
function guardHistory(win: TagManagerWindow, loaded: AnalyticsScope) {
  for (const [method, load] of [["pushState", "assign"], ["replaceState", "replace"]] as const) {
    const original = win.history[method];
    win.history[method] = function (this: History, state: unknown, unused: string, address?: string | URL | null) {
      if (address != null) {
        const next = new URL(address, win.location.href);
        if (isStricter(analyticsScope(next.pathname), loaded)) {
          win.clarity?.("stop");
          win.location[load](next.href);
          return;
        }
      }
      original.call(this, state, unused, address);
    };
  }
}

function loadTagManager(win: TagManagerWindow, containerId: string) {
  const scope = currentScope(win);
  if (scope === "none" || win.uncoilTagManagerScope) return;
  win.uncoilTagManagerScope = scope;
  guardHistory(win, scope);
  setPageAddress(win);
  const layer = (win.dataLayer ??= []);
  // First in line, so it applies to events that were queued before the container loaded.
  if (scope === "counts") layer.unshift({ "gtm.blocklist": BLOCKED_TAG_TYPES });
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
  const scope = currentScope(win);
  const loaded = win.uncoilTagManagerScope;
  if (loaded) {
    // Only the browser's back and forward buttons get here with a stricter page.
    if (isStricter(scope, loaded)) {
      win.clarity?.("stop");
      win.location.reload();
    } else setPageAddress(win);
    return () => {};
  }
  if (scope === "none") return () => {};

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
