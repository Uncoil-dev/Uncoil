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
