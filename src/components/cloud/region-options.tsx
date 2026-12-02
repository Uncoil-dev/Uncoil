"use client";

import { useState } from "react";

export type RegionOption = { id: string; name: string; shortName: string; hostname: string; location: string };

/** Regions shown greyed out until they open. A name drops off this list once that region is offered. */
const COMING_SOON = ["United States", "Asia", "Japan", "HIPAA"];

export function comingSoon(regions: readonly RegionOption[]) {
  return COMING_SOON.filter((name) => !regions.some((region) => region.name === name));
}

/** Picking a region: shows the picked state, then hands over to the connecting screen. */
export function useChoose(next: string, intent: "explore" | "build") {
  const [pending, setPending] = useState<string | null>(null);
  function choose(regionId: string) {
    if (pending) return;
    setPending(regionId);
    const target = `/cloud/connecting?region=${encodeURIComponent(regionId)}&next=${encodeURIComponent(next)}&intent=${intent}`;
    // Show the picked state before the browser may cross to a different regional origin, so a
    // click never appears to do nothing.
    window.setTimeout(() => window.location.assign(target), 120);
  }
  return { pending, choose };
}
