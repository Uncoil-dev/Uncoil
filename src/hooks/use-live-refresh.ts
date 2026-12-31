"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";
import { LIVE_FALLBACK_MS, nextLiveRefresh, pollWhileVisible, type LiveRefreshState } from "@/lib/poll-while-visible";

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/**
 * Calls `refresh` when new data reaches the project (the activity mark moves at most once a minute),
 * waits while the tab is hidden, and refreshes every ten minutes as a fallback so time windows roll over.
 * A quiet project with an open tab costs no backend calls between fallbacks.
 */
export function useLiveRefresh(projectId: string | null | undefined, refresh: () => void) {
  const mark = useQuery(api.projectActivity.lastActivity, projectId && projectId !== DEMO_PROJECT_ID ? { projectId } : "skip");
  useRefreshOnMark(mark, Boolean(projectId), refresh);
}

/** The timing behind useLiveRefresh, for callers that read the activity mark themselves. */
export function useRefreshOnMark(mark: number | null | undefined, active: boolean, refresh: () => void) {
  const refreshRef = useRef(refresh);
  const state = useRef<LiveRefreshState>({ seen: undefined, pending: false });
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "hidden", () => false);

  useEffect(() => { refreshRef.current = refresh; }, [refresh]);

  useEffect(() => {
    const step = nextLiveRefresh(state.current, mark, hidden);
    state.current = step.state;
    if (step.refresh) refreshRef.current();
  }, [mark, hidden]);

  useEffect(() => {
    if (!active) return;
    return pollWhileVisible(() => refreshRef.current(), LIVE_FALLBACK_MS);
  }, [active]);
}

/** Calls `refresh` when a small live value changes. One that is only now arriving is not a change: the first read is already on its way. */
export function useRefreshOnChange(value: string | undefined, refresh: () => void) {
  const refreshRef = useRef(refresh);
  const seen = useRef(value);

  useEffect(() => { refreshRef.current = refresh; }, [refresh]);

  useEffect(() => {
    if (value === undefined) return;
    if (seen.current !== undefined && seen.current !== value) refreshRef.current();
    seen.current = value;
  }, [value]);
}
