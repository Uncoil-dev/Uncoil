"use client";

import { useSyncExternalStore } from "react";

// Starred traces are kept per browser, newest first, so a reference trace stays one click away while debugging.
const STARRED_STORAGE = "uncoil.tracing.starred";
export const MAX_STARRED = 200;

const EMPTY: readonly string[] = [];
let cache: { raw: string | null; ids: readonly string[] } = { raw: null, ids: EMPTY };

function parse(raw: string | null): readonly string[] {
  if (!raw) return EMPTY;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(0, MAX_STARRED) : EMPTY;
  } catch { return EMPTY; }
}

export function readStarred(): readonly string[] {
  let raw: string | null = null;
  try { raw = localStorage.getItem(STARRED_STORAGE); } catch { return cache.ids; }
  // Return the same array until the stored text changes so useSyncExternalStore sees a stable snapshot.
  if (raw !== cache.raw) cache = { raw, ids: parse(raw) };
  return cache.ids;
}

export function nextStarred(ids: readonly string[], runId: string): string[] {
  if (ids.includes(runId)) return ids.filter((id) => id !== runId);
  return [runId, ...ids].slice(0, MAX_STARRED);
}

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function toggleStarred(runId: string) {
  const next = nextStarred(readStarred(), runId);
  try { localStorage.setItem(STARRED_STORAGE, JSON.stringify(next)); } catch { cache = { raw: cache.raw, ids: next }; }
  listeners.forEach((listener) => listener());
}

export function useStarred(): readonly string[] {
  return useSyncExternalStore(subscribe, readStarred, () => EMPTY);
}
