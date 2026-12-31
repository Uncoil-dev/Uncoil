"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { sendVisit } from "@/lib/visits";

// Kept outside the component, so a layout that mounts again in the same document is not a new arrival.
let countedPath: string | null = null;

/** Adds each opened page to the daily totals. Renders nothing. */
export function VisitCounter() {
  const pathname = usePathname();
  useEffect(() => {
    if (countedPath === pathname) return;
    const first = countedPath === null;
    countedPath = pathname;
    sendVisit(window, first);
  }, [pathname]);
  return null;
}
