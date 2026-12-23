import type { AnalyticsScope } from "./analytics-scope.ts";

/** Tag types that can run a screen recorder or send to anyone but Google. */
export const BLOCKED_TAG_TYPES = ["customScripts", "customPixels", "nonGoogleScripts", "nonGoogleIframes", "nonGooglePixels", "sandboxedScripts"];

const STRICTNESS: Record<AnalyticsScope, number> = { full: 0, counts: 1, none: 2 };

type TagManagerWindow = Window & {
  dataLayer?: unknown[];
  clarity?: (...args: unknown[]) => void;
  uncoilTagManagerScope?: AnalyticsScope;
};

function loadTagManager(win: TagManagerWindow, containerId: string, scope: AnalyticsScope) {
  if (win.uncoilTagManagerScope) return;
  win.uncoilTagManagerScope = scope;
  const layer = (win.dataLayer ??= []);
  if (scope === "counts") layer.push({ "gtm.blocklist": BLOCKED_TAG_TYPES });
  layer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const script = win.document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtm.js?id=${containerId}`;
  win.document.head.appendChild(script);
}

/**
 * A container cannot be unloaded. When the new page allows less than the loaded
 * container does, stop any recording and reload the page without that container.
 */
export function leaveLooserTagManager(win: TagManagerWindow, scope: AnalyticsScope) {
  const loaded = win.uncoilTagManagerScope;
  if (!loaded || STRICTNESS[scope] <= STRICTNESS[loaded]) return;
  win.clarity?.("stop");
  // The router writes the new address in the same commit, sometimes after this runs. Reload once it is there.
  queueMicrotask(() => win.location.reload());
}

/** Loads the container once the browser is idle. Returns a cleanup that cancels a load that has not started. */
export function scheduleTagManager(win: TagManagerWindow, containerId: string, scope: AnalyticsScope): () => void {
  if (scope === "none" || win.uncoilTagManagerScope) return () => {};
  let cancelled = false;
  const load = () => { if (!cancelled) loadTagManager(win, containerId, scope); };
  const whenIdle = () => {
    if (typeof win.requestIdleCallback === "function") win.requestIdleCallback(load);
    else win.setTimeout(load, 1);
  };
  if (win.document.readyState === "complete") whenIdle();
  else win.addEventListener("load", whenIdle, { once: true });
  return () => { cancelled = true; };
}
