export type TableOrder = { sort: string; dir: "asc" | "desc" };

/** The order the trace and step lists open with. */
export const NEWEST_FIRST: TableOrder = { sort: "startedAt", dir: "desc" };
/** The order steps open with once they are grouped by name. */
export const COSTLIEST_FIRST: TableOrder = { sort: "cost", dir: "desc" };

/** The order the URL asks for. No sort in the URL means newest first. */
export function orderFrom(query: Record<string, string>): TableOrder {
  return { sort: query.sort ?? NEWEST_FIRST.sort, dir: query.dir === "asc" ? "asc" : "desc" };
}

export function sameOrder(a: TableOrder, b: TableOrder): boolean {
  return a.sort === b.sort && a.dir === b.dir;
}

/** Clicking a column header: highest first, then lowest first, then back to the list's normal order. */
export function nextOrder(current: TableOrder, column: string, normal: TableOrder): TableOrder {
  if (current.sort !== column) return { sort: column, dir: "desc" };
  return current.dir === "desc" ? { sort: column, dir: "asc" } : normal;
}

/** The query keys for an order. Newest first clears them, so a reset leaves nothing behind in the URL. */
export function orderPatch(order: TableOrder): Record<string, string> {
  return sameOrder(order, NEWEST_FIRST) ? { sort: "", dir: "" } : { ...order };
}
