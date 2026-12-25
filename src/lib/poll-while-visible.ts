/** How often dashboard panels refresh on their own while the tab is open. */
export const DASHBOARD_POLL_MS = 60_000;

type VisibilityTarget = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Calls `load` every `intervalMs` while the page is visible, skips ticks while it is hidden, and
 * loads once right away when the page becomes visible again after a skipped tick.
 * Returns a function that stops polling.
 */
export function pollWhileVisible(load: () => void, intervalMs: number = DASHBOARD_POLL_MS, doc: VisibilityTarget = document): () => void {
  let missed = false;
  const tick = () => {
    if (doc.visibilityState === "hidden") { missed = true; return; }
    load();
  };
  const onVisibility = () => {
    if (doc.visibilityState !== "hidden" && missed) { missed = false; load(); }
  };
  const timer = setInterval(tick, intervalMs);
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    clearInterval(timer);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}

/** How often a panel that follows live activity still refreshes on its own, for time windows that roll over. */
export const LIVE_FALLBACK_MS = 10 * 60_000;

export type LiveRefreshState = { seen: number | null | undefined; pending: boolean };

/**
 * Decides whether a panel should reload after the project's activity mark (or the page's visibility)
 * changed. The first mark only records where the panel started, since the panel loads on mount anyway.
 * A change seen while the page is hidden waits until the page is shown.
 */
export function nextLiveRefresh(state: LiveRefreshState, mark: number | null | undefined, hidden: boolean): { state: LiveRefreshState; refresh: boolean } {
  if (mark === undefined) return { state, refresh: false };
  if (state.seen === undefined) return { state: { seen: mark, pending: false }, refresh: false };
  const pending = state.pending || mark !== state.seen;
  if (!pending) return { state, refresh: false };
  if (hidden) return { state: { seen: mark, pending: true }, refresh: false };
  return { state: { seen: mark, pending: false }, refresh: true };
}

/**
 * The newest activity mark of several projects, to the minute, so a panel that covers many busy projects
 * reloads at most once a minute. Undefined while any mark is loading; null when no project has data.
 */
export function latestMark(marks: Array<number | null | undefined | Error>): number | null | undefined {
  if (marks.includes(undefined)) return undefined;
  const times = marks.filter((mark): mark is number => typeof mark === "number");
  return times.length ? Math.floor(Math.max(...times) / 60_000) : null;
}
