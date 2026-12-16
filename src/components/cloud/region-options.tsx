"use client";

import { useState } from "react";

export type RegionOption = { id: string; name: string; shortName: string; hostname: string; location: string };

/**
 * Regions shown greyed out until they open, each with where it will run, as Europe runs in
 * France and Ireland. A region drops off this list once it is offered.
 */
const COMING_SOON = [
  { name: "United States", place: "Virginia" },
  { name: "Asia", place: "Japan" },
  { name: "HIPAA", place: "United States" },
];

export function comingSoon(regions: readonly RegionOption[]) {
  return COMING_SOON.filter((soon) => !regions.some((region) => region.name === soon.name));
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
    window.setTimeout(() => window.location.assign(new URL(target, window.location.origin).href), 120);
  }
  return { pending, choose };
}
