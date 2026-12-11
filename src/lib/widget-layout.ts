import { GRID_COLUMNS, type WidgetLayout } from "../../convex/dashboardWidgetConfig";

export type PlacedWidget = { id: string; position: number; layout?: WidgetLayout; wide?: boolean; small?: boolean };
export type GridItem = WidgetLayout & { i: string };

/** Rows of 40 px with 16 px gaps: a default tile (7 rows) is about as tall as the old fixed panels. */
export const ROW_HEIGHT = 40;
export const GRID_GAP = 16;
const TALL = 7;
const SHORT = 4;

/** Pixel height of a tile that spans `rows` grid rows. */
export const tileHeight = (rows: number) => rows * ROW_HEIGHT + (rows - 1) * GRID_GAP;

/**
 * Where every tile sits. Saved places are kept; tiles never moved yet flow in `position` order below them,
 * wide ones across the board, the rest two to a row, single numbers three to a row.
 */
export function boardLayout(widgets: PlacedWidget[]): GridItem[] {
  const ordered = [...widgets].sort((a, b) => a.position - b.position);
  const placed: GridItem[] = ordered.filter((w) => w.layout).map((w) => ({ i: w.id, ...w.layout! }));
  let y = placed.reduce((bottom, item) => Math.max(bottom, item.y + item.h), 0);
  let x = 0;
  let rowHeight = 0;
  for (const widget of ordered.filter((w) => !w.layout)) {
    const w = widget.wide ? GRID_COLUMNS : widget.small ? 4 : 6;
    const h = widget.small ? SHORT : TALL;
    if (x + w > GRID_COLUMNS) { y += rowHeight; x = 0; rowHeight = 0; }
    placed.push({ i: widget.id, x, y, w, h });
    x += w;
    rowHeight = Math.max(rowHeight, h);
  }
  return placed;
}

/** True when two layouts put every tile in the same place, so an unchanged drop is not saved. */
export function sameLayout(a: GridItem[], b: GridItem[]) {
  const key = (items: GridItem[]) => items.map(({ i, x, y, w, h }) => `${i}:${x},${y},${w},${h}`).sort().join("|");
  return key(a) === key(b);
}
