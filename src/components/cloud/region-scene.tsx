"use client";

import { useRef, type RefObject } from "react";
import { groundArt, robotInFront, trailMarker } from "@/components/marketing/home/hero-art";
import { INK, YELLOW, flag, pines, type Scene } from "@/components/marketing/home/pixels";
import { clearStars, landscapeUnder, toBuffer, useCopyBoxes } from "@/components/marketing/home/sky";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas, type Frame } from "@/components/marketing/home/use-grid";
import { regionBeat, regionStones } from "./region-scene-beats";

// Markers for regions that are not open yet: cream at a third, so they read as "not yet".
const DIM = (255 << 24) | (0x52 << 16) | (0x51 << 8) | 0x4f;

type Props = {
  /** How many regions stand on the path; the first is the open one. */
  count: number;
  /** CSS px kept clear below the ground line for the labels. */
  reserve: number;
  /** The element the scene fills; its `[data-clear]` text keeps the sky and hills clear behind it. */
  sceneRef?: RefObject<HTMLElement | null>;
  /** Called with the middle of each region's marker, as a fraction of the scene width. */
  onStops?: (centres: readonly number[]) => void;
  /** Plays the walk faster than real time, for the short connecting screen. */
  pace?: number;
};

/**
 * The homepage's night path for the region step: the robot walks in to the open region and plants
 * its flag, and the regions still to come stand further along the path as dim markers.
 */
export function RegionScene({ count, reserve, sceneRef, onStops, pace = 1 }: Props) {
  const still = useCalm();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const noScene = useRef<HTMLElement | null>(null);
  const copy = useCopyBoxes(sceneRef ?? noScene);
  const lastStops = useRef("");

  useGridCanvas(
    canvasRef,
    ({ px, scale, seconds }: Frame) => {
      const groundY = px.h - Math.ceil(reserve / scale);
      const s: Scene = { px, cam: 0, groundY, t: seconds };
      const words = toBuffer(copy.current, scale, 6);
      landscapeUnder(s, 0.8, 0.75, words);
      clearStars(px, words);

      const stones = regionStones(px.w, count);
      const beat = regionBeat(seconds * pace, still);
      const goal = stones[0];
      const rx = Math.round(-10 + (goal - 14 + 10) * beat.walk);
      pines(s, stones.map((x) => [x - 10, x + 20] as const), 1);
      // The path the robot has walked is lit, up to the open region.
      groundArt(s, [], (wx) => (wx < Math.min(rx + 6, goal + 11) ? YELLOW : undefined));
      stones.slice(1).forEach((x) => trailMarker(px, x, groundY, DIM));
      flag(px, goal + 5, groundY - 3, beat.flag);
      robotInFront(px, rx, groundY - 3, beat.walking ? Math.floor(seconds * 8) : 0);

      const centres = stones.map((x) => (x + 5.5) / px.w);
      const key = centres.join();
      if (key !== lastStops.current) {
        lastStops.current = key;
        onStops?.(centres);
      }
      // Below the ground line the scene is plain night, so the labels there sit on solid black.
      px.rect(0, groundY + 5, px.w, px.h, INK);
    },
    { still },
  );

  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <canvas ref={canvasRef} className="block [image-rendering:pixelated]" />
    </div>
  );
}

