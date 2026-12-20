/** Most rows one export collects. A larger result is cut here and the download says so. */
export const EXPORT_ROW_CAP = 5_000;
export const EXPORT_PAGE_SIZE = 200;

/**
 * Collects every row that matches the current list, one page after another, up to the cap.
 * `load` fetches a page (1-based) of EXPORT_PAGE_SIZE rows. Returns the rows and whether the cap cut the result short.
 */
export async function collectExportRows<T>(total: number, load: (page: number) => Promise<T[]>, cap = EXPORT_ROW_CAP) {
  const wanted = Math.min(total, cap);
  const rows: T[] = [];
  for (let page = 1; rows.length < wanted; page++) {
    const batch = await load(page);
    if (!batch.length) break;
    rows.push(...batch);
  }
  return { rows: rows.slice(0, wanted), truncated: total > cap };
}

/** Notice shown after a download that left matching traces out; null when the export holds all of them. */
export function exportTruncationNotice(total: number, exported: number) {
  if (exported >= total) return null;
  return `Exported the first ${exported.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} traces. Narrow the filters to export the rest.`;
}
