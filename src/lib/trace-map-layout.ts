import { stepKind } from "../components/dashboard/tracing/format";

export type MapItem = { key: string; type: string; spanIds: string[]; failed: number };
export type MapLink = { id: string; source: string; target: string; count: number };
export type Point = { x: number; y: number };

export const MAP_CARD = { width: 220, height: 64, failedHeight: 96 };
const SPINE_GAP = 56, COLUMN_GAP = 20, ROW_GAP = 40, GRID_OFFSET = 72, TRUNK = 28;

const isTool = (item: MapItem) => ["tool", "retrieval"].includes(stepKind(item.type));
export const cardHeight = (item: MapItem) => (item.failed ? MAP_CARD.failedHeight : MAP_CARD.height);

/**
 * Lays the Flow graph out so a long run fits one screen with readable cards. Callers (start, agents,
 * models, end) run down a spine in first-seen order. Each caller's tools sit in a grid to its right,
 * failures first and then by use, wrapped into rows. A caller-to-tool line runs down a trunk left of
 * the grid and along the gap above the tool's row, so lines never cross a card.
 */
export function mapLayout(items: MapItem[], links: MapLink[], columns?: number) {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const callerOf = new Map<string, string>();
  for (const tool of items.filter(isTool)) {
    const callers = links.filter((link) => (link.target === tool.key || link.source === tool.key))
      .map((link) => ({ caller: link.target === tool.key ? link.source : link.target, count: link.count }))
      .filter(({ caller }) => byKey.has(caller) && !isTool(byKey.get(caller)!));
    const best = callers.sort((a, b) => b.count - a.count)[0];
    callerOf.set(tool.key, best?.caller ?? "__start__");
  }
  const positions = new Map<string, Point>();
  const grids = new Map<string, { left: number; rows: number[] }>();
  let y = 0;
  for (const caller of items.filter((item) => !isTool(item))) {
    positions.set(caller.key, { x: 0, y });
    const tools = items.filter((item) => isTool(item) && callerOf.get(item.key) === caller.key)
      .sort((a, b) => Number(b.failed > 0) - Number(a.failed > 0) || b.spanIds.length - a.spanIds.length);
    let bottom = y + cardHeight(caller);
    if (tools.length) {
      const perRow = columns ?? (tools.length > 12 ? 3 : 2);
      const left = MAP_CARD.width + GRID_OFFSET;
      const rows: number[] = [];
      let rowTop = y + MAP_CARD.height / 2 + ROW_GAP;
      for (let start = 0; start < tools.length; start += perRow) {
        const row = tools.slice(start, start + perRow);
        rows.push(rowTop);
        row.forEach((tool, index) => positions.set(tool.key, { x: left + index * (MAP_CARD.width + COLUMN_GAP), y: rowTop }));
        rowTop += Math.max(...row.map(cardHeight)) + ROW_GAP;
      }
      grids.set(caller.key, { left, rows });
      bottom = Math.max(bottom, rowTop - ROW_GAP);
    }
    y = bottom + SPINE_GAP;
  }
  // Lines from a caller into its own grid: right edge of the caller, down the trunk, along the gap, down into the card.
  const routes = new Map<string, Point[]>();
  for (const link of links) {
    const [caller, tool] = isTool(byKey.get(link.target) ?? { key: "", type: "", spanIds: [], failed: 0 }) ? [link.source, link.target] : [link.target, link.source];
    const grid = grids.get(caller);
    const from = positions.get(caller), to = positions.get(tool);
    if (!grid || !from || !to || callerOf.get(tool) !== caller) continue;
    const trunk = grid.left - TRUNK, gap = to.y - ROW_GAP / 2, center = to.x + MAP_CARD.width / 2;
    routes.set(link.id, [{ x: MAP_CARD.width, y: from.y + MAP_CARD.height / 2 }, { x: trunk, y: from.y + MAP_CARD.height / 2 }, { x: trunk, y: gap }, { x: center, y: gap }, { x: center, y: to.y }]);
  }
  return { positions, routes };
}
