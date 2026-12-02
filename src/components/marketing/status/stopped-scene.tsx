"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { YELLOW, pines, type Scene } from "@/components/marketing/home/pixels";
import { bridgeArt, groundArt, robotInFront } from "@/components/marketing/home/hero-art";
import { landscapeUnder } from "@/components/marketing/home/sky";
import { useCalm } from "@/components/marketing/home/use-calm";
import { useGridCanvas } from "@/components/marketing/home/use-grid";

/** Width of the cut in the path, in grid cells: room for three bridge planks. */
const GAP = 36;
/** Cells the robot walks per second. */
const SPEED = 26;

type Props = {
  /** `gap`: the path just ends at a cut. `bridge`: a bridge crosses the cut with one plank missing. */
  kind: "gap" | "bridge";
  /** The cut opens under this element (the broken step of the run line), so the two read as one. */
  under?: RefObject<Element | null>;
  /** Where the cut sits as a share of the width when there is nothing to line it up with. */
  at?: number;
  className?: string;
};

/**
 * The homepage's night path, stopped: the robot walks in from the left, lighting the stones it
 * crosses, and halts at a cut in the path with its "!" up. Nothing past the cut is lit.
 */
export function StoppedScene({ kind, under, at = 0.5, className = "" }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const calm = useCalm();
  // Centre of the cut in CSS px from the canvas's left edge, measured from `under`.
  const [centre, setCentre] = useState<number | null>(null);

  useEffect(() => {
    const measure = () => {
      const mark = under?.current;
      const canvas = ref.current;
      if (!mark || !canvas) return;
      const m = mark.getBoundingClientRect();
      setCentre(Math.round(m.left + m.width / 2 - canvas.getBoundingClientRect().left));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [under]);

  useGridCanvas(
    ref,
    ({ px, scale, seconds }) => {
      const groundY = px.h - Math.min(12, Math.round(px.h * 0.3));
      const mid = centre === null ? Math.round(at * px.w) : Math.round(centre / scale);
      // Keep the cut on screen with room for the robot before it.
      const x0 = Math.max(26, Math.min(px.w - GAP - 8, mid - GAP / 2));
      const x1 = x0 + GAP;
      const stop = x0 - 7;
      const rx = calm ? stop : Math.min(stop, Math.round(-8 + seconds * SPEED));
      const arrived = rx >= stop;

      const s: Scene = { px, cam: 0, groundY, t: seconds };
      landscapeUnder(s, 0.8, 0.5, [], { stars: 60, sun: -1, bands: 0 });
      pines(s, [[x0, x1]], 1);
      groundArt(s, [[x0, x1]], (wx) => (wx < rx + 4 ? YELLOW : undefined));
      if (kind === "bridge") bridgeArt(px, x0, x1, groundY, 1);
      // The "!" comes up a beat after the robot stops, and stays.
      const alert = arrived && (calm || seconds > (stop + 8) / SPEED + 0.25);
      robotInFront(px, rx, groundY - 3, arrived ? 0 : Math.floor(seconds * 8), alert, false, { solid: true });
    },
    { still: calm, redraw: `${kind}:${centre}` },
  );

  return (
    <div className={`overflow-hidden bg-[#090909] ${className}`} aria-hidden="true">
      <canvas ref={ref} className="block [image-rendering:pixelated]" />
    </div>
  );
}
