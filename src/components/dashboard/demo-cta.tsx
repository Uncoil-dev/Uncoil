"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** Whether this page is shown inside another page's frame. */
export function useFramed() {
  return useSyncExternalStore(noop, () => window.self !== window.top, () => false);
}

/** The demo's floating sign-up buttons; hidden when the demo is shown inside another page. */
export function DemoCta({ children }: { children: React.ReactNode }) {
  const framed = useFramed();
  return framed ? null : <>{children}</>;
}
