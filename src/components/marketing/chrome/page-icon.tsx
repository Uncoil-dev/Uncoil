"use client";

import { spritePaths } from "@/components/marketing/home/kit";
import { useCell } from "@/components/marketing/home/use-grid";
import { ICON_SIZE, iconFor } from "./page-icons";

/** A page's pixel icon on the page grid. It takes the text colour, with yellow details. */
export function PageIcon({ menu, index, scale = 0.67, className = "" }: { menu: string; index: number; scale?: number; className?: string }) {
  const cell = useCell() * scale;
  const { cream, yellow } = spritePaths(iconFor(menu, index));
  return (
    <svg viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`} width={ICON_SIZE * cell} height={ICON_SIZE * cell} shapeRendering="crispEdges" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d={cream} fill="currentColor" />
      <path d={yellow} fill="#f4d44d" />
    </svg>
  );
}

/**
 * The yellow edge that closes an open menu: one solid line, a grid cell thick, so the menu reads
 * as its own layer and not as part of the page below.
 */
export function MenuEdge({ className = "" }: { className?: string }) {
  const cell = useCell();
  return <span className={`pointer-events-none block w-full bg-[#f4d44d] ${className}`} style={{ height: cell }} aria-hidden="true" />;
}
