"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** The demo's floating sign-up buttons; hidden when the demo is shown inside another page. */
export function DemoCta({ children }: { children: React.ReactNode }) {
  const framed = useSyncExternalStore(noop, () => window.self !== window.top, () => false);
  return framed ? null : <>{children}</>;
}
