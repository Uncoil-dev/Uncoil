"use client";

import { KIT, SPRITE, spritePaths } from "@/components/marketing/home/kit";
import { useCell } from "@/components/marketing/home/use-grid";

/** One of the homepage's item sprites on the page grid. It takes the text colour, with yellow details. */
export function KitSprite({ i, scale = 1, className = "" }: { i: number; scale?: number; className?: string }) {
  const cell = useCell() * scale;
  const { cream, yellow } = spritePaths(KIT[i % KIT.length].sprite);
  return (
    <svg viewBox={`0 0 ${SPRITE} ${SPRITE}`} width={SPRITE * cell} height={SPRITE * cell} shapeRendering="crispEdges" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/** A bridge plank from the pixel world, used between words in a moving strip. */
export function Plank({ className = "" }: { className?: string }) {
  const cell = useCell();
  return (
    <svg viewBox="0 0 8 3" width={8 * cell} height={3 * cell} shapeRendering="crispEdges" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="8" height="2" fill="#090909" />
      <rect x="2" y="1" width="1" height="1" fill="#f4d44d" />
      <rect x="1" y="2" width="6" height="1" fill="#090909" />
    </svg>
  );
}
