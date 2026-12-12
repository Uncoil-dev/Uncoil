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
