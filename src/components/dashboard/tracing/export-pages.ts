/** Most rows one export collects. A larger result is cut here and the download says so. */
export const EXPORT_ROW_CAP = 5_000;
export const EXPORT_PAGE_SIZE = 200;
/** Consecutive pages with no new row before the export gives up. */
const MAX_STALLED_PAGES = 3;

/**
 * Collects every row that matches the current list, one page after another, up to the cap.
 * `load` fetches a page (1-based) of EXPORT_PAGE_SIZE rows. Returns the rows, whether the cap cut the result short, and whether fewer rows than wanted could be read (`incomplete`).
 * With `getKey`, a row whose key was already collected is skipped, so runs that arrive mid-export (which shift
 * later pages) or repeated run IDs do not appear twice.
 */
export async function collectExportRows<T>(
  total: number,
  load: (page: number) => Promise<T[]>,
  cap = EXPORT_ROW_CAP,
  getKey?: (row: T) => string,
) {
  const wanted = Math.min(total, cap);
  const rows: T[] = [];
  const seen = new Set<string>();
  let stalled = 0;
  for (let page = 1; rows.length < wanted && stalled < MAX_STALLED_PAGES; page++) {
    const batch = await load(page);
    if (!batch.length) break;
    const before = rows.length;
    for (const row of batch) {
      if (getKey) {
        const key = getKey(row);
        if (seen.has(key)) continue;
        seen.add(key);
      }
      rows.push(row);
    }
    // Pages that add nothing new (the server repeating itself) are retried a few times, then given up on.
    stalled = rows.length === before ? stalled + 1 : 0;
  }
  const kept = rows.slice(0, wanted);
  return { rows: kept, truncated: total > cap, incomplete: kept.length < wanted };
}
