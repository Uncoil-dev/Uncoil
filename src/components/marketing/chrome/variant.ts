"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * Which design option a preview link asks for, such as `?menu=3`. Returns 0 when none is set, so
 * the site keeps its current menu, footer and error page for everyone else.
 */
export function useVariant(key: "menu" | "footer" | "error"): number {
  return useSyncExternalStore(
    noop,
    () => Number(new URLSearchParams(window.location.search).get(key)) || 0,
    () => 0,
  );
}
