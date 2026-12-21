/** How often the Tracing list refetches while the project is receiving data. */
export const LIVE_ACTIVE_MS = 5_000;
/** How often it refetches when the project's activity mark has not moved for a while. */
export const LIVE_IDLE_MS = 60_000;
/** How often it refetches when there is no activity mark to follow (the demo project). */
export const LIVE_UNMARKED_MS = 15_000;
/** How long after the last mark change a project still counts as receiving data. */
export const LIVE_ACTIVE_WINDOW_MS = 2 * 60_000;

/**
 * Delay before the next live refetch. A project that is ingesting keeps the fast cadence; a quiet one
 * waits for the activity mark to move (the caller restarts the timer when it does) or for the idle
 * interval. Failures back off exponentially up to the idle interval.
 */
export function livePollDelay(input: { hasMark: boolean; msSinceMarkChange: number; failures: number }): number {
  const base = !input.hasMark ? LIVE_UNMARKED_MS : input.msSinceMarkChange < LIVE_ACTIVE_WINDOW_MS ? LIVE_ACTIVE_MS : LIVE_IDLE_MS;
  return Math.min(base * 2 ** Math.max(0, input.failures), LIVE_IDLE_MS);
}

type ReturnTarget = {
  document: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  window: Pick<Window, "addEventListener" | "removeEventListener">;
};

/**
 * Calls `catchUp` when the tab becomes visible again or the browser comes back online, so a poll that
 * slept (or skipped a tick while hidden) refreshes right away instead of after its next interval.
 * Returns a function that removes the listeners.
 */
export function catchUpOnReturn(catchUp: () => void, target: ReturnTarget = { document, window }): () => void {
  const onVisible = () => { if (target.document.visibilityState !== "hidden") catchUp(); };
  target.document.addEventListener("visibilitychange", onVisible);
  target.window.addEventListener("online", catchUp);
  return () => {
    target.document.removeEventListener("visibilitychange", onVisible);
    target.window.removeEventListener("online", catchUp);
  };
}
