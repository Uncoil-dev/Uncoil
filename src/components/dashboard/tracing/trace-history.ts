import { useMemo, useRef } from "react";
import { listQuery } from "./format";

export type TraceQuery = Record<string, string>;

/**
 * Key kept in history.state of the entry that opening a trace created. It holds the list filters the trace was
 * opened from, so closing can step back to the list entry instead of stacking a new one. It is dropped as soon as
 * the filters change while the trace is open (the previous entry would then show different filters).
 */
export const LIST_MARK = "uncoilTraceList";
const SCROLL_PREFIX = "uncoil.tracing.scroll:";
const SCROLL_MAX_AGE_MS = 30 * 60_000;

type HistoryWindow = {
  history: Pick<History, "pushState" | "replaceState" | "back" | "state">;
  location: Pick<Location, "pathname" | "search">;
};

/** Reads the query keys of a location search string, with the same length limits the explorer applies. */
export function queryFromSearch(search: string): TraceQuery {
  const query: TraceQuery = {};
  for (const [key, value] of new URLSearchParams(search)) if (value) query[key] = value.slice(0, key === "q" || key === "sort" ? 200 : 4096);
  return query;
}

/** The page URL for a query. A shared run link (/tracing/<id>) is rewritten to /tracing. */
export function traceUrl(pathname: string, query: TraceQuery): string {
  const params = new URLSearchParams(query);
  return `${pathname.replace(/\/tracing\/[^/]+\/?$/, "/tracing")}${params.size ? `?${params}` : ""}`;
}

export function listMark(query: TraceQuery): string {
  return JSON.stringify(listQuery(query));
}

/** The list URL a trace was opened from, used to find the saved scroll position. */
export function locationKey(win: Pick<HistoryWindow, "location">): string {
  return `${win.location.pathname}${win.location.search}`;
}

/**
 * Writes the query to the address bar. Opening a trace from a list (intent set, no trace before, one now) pushes
 * exactly one entry; everything else (typing, live refresh, filters, prev/next, the first sync of a deep link)
 * replaces the current entry. Returns what it did.
 */
export function syncTraceUrl(win: HistoryWindow, query: TraceQuery, previous: TraceQuery | null, pushIntent: boolean): "push" | "replace" {
  const url = traceUrl(win.location.pathname, query);
  const mark = listMark(query);
  if (pushIntent && previous && !previous.trace && query.trace) {
    win.history.pushState({ [LIST_MARK]: mark }, "", url);
    return "push";
  }
  const current = (win.history.state ?? null) as Record<string, unknown> | null;
  const { [LIST_MARK]: stored, ...rest } = current ?? {};
  const next = query.trace && stored === mark ? { ...rest, [LIST_MARK]: stored } : Object.keys(rest).length ? rest : null;
  win.history.replaceState(next, "", url);
  return "replace";
}

/**
 * Closing the panel: when the entry was created by opening it, go back to the list entry; a deep link has no list
 * entry behind it, so the caller replaces the URL instead. Returns "back" or "replace".
 */
export function closeTraceHistory(win: Pick<HistoryWindow, "history">): "back" | "replace" {
  const state = win.history.state as Record<string, unknown> | null;
  if (state && typeof state[LIST_MARK] === "string") {
    win.history.back();
    return "back";
  }
  return "replace";
}

type ScrollStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function saveListScroll(store: ScrollStore, key: string, top: number, now = Date.now()) {
  try { store.setItem(SCROLL_PREFIX + key, JSON.stringify({ top, at: now })); } catch {}
}

/** Returns the saved scroll position for a list URL once, or null when there is none or it is old. */
export function takeListScroll(store: ScrollStore, key: string, now = Date.now()): number | null {
  try {
    const raw = store.getItem(SCROLL_PREFIX + key);
    if (!raw) return null;
    store.removeItem(SCROLL_PREFIX + key);
    const saved = JSON.parse(raw) as { top?: unknown; at?: unknown };
    if (typeof saved.top !== "number" || typeof saved.at !== "number" || now - saved.at > SCROLL_MAX_AGE_MS) return null;
    return saved.top;
  } catch {
    return null;
  }
}

/** Whether the next trace open should push a history entry. Wrapped in a hook so callers never read a ref while rendering. */
export function usePushIntent() {
  const ref = useRef(false);
  return useMemo(() => ({
    mark: () => { ref.current = true; },
    take: () => { const value = ref.current; ref.current = false; return value; },
    clear: () => { ref.current = false; },
  }), []);
}
