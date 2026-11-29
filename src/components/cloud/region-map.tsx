"use client";

import { useRef } from "react";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";
import { drawRegionMap, type Beacon } from "./region-map-art";

/**
 * The night-time pixel world behind the region picker and the loading screen, drawn on the
 * homepage's pixel grid. Fills its parent; give the parent the map's 180:67 shape.
 */
export function RegionMap({ beacons, active, connecting = false }: { beacons: readonly Beacon[]; active: string | null; connecting?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  useGridCanvas(
    ref,
    ({ px, seconds }) =>
      drawRegionMap(px, {
        beacons,
        active,
        // Reduced motion shows the finished scene: no sweep, no flying pixels.
        seconds: calm ? 0.4 : seconds,
        connect: connecting ? (calm ? 1 : Math.min(1, seconds / 1.4)) : undefined,
      }),
    { still: calm, redraw: `${active}-${beacons.length}` },
  );
  return <canvas ref={ref} aria-hidden="true" className="absolute left-0 top-0 block [image-rendering:pixelated]" />;
}
