/**
 * The time range picked on Tracing, Costs or Failures, so it stays picked when moving between them. It is kept
 * per project for this browser tab only: another project, or a link opened in a new window, starts fresh.
 */
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";

export type TimeChoice = { range?: string; from?: string; to?: string };

/** Page keys that only change how a page looks, so a link holding nothing else is a plain visit. */
const LAYOUT_KEYS = new Set(["mode", "by"]);

export function timeRangeStorageKey(projectId: string) {
  return `uncoil.timeRange.${projectId}`;
}

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** A preset such as "7d", or a fixed window in ms. Anything else is treated as nothing picked. */
function clean({ range, from, to }: TimeChoice): TimeChoice {
  if (from && to && /^\d+$/.test(from) && /^\d+$/.test(to)) return { from, to };
  return range && /^\d+[mhd]$/.test(range) ? { range } : {};
}

export function readTimeRange(projectId: string, store: Storage | null = storage()): TimeChoice {
  if (projectId === DEMO_PROJECT_ID) return {};
  try {
    return clean(JSON.parse(store?.getItem(timeRangeStorageKey(projectId)) ?? "{}") as TimeChoice);
  } catch {
    return {};
  }
}

/** Remembers what the person picked; an empty choice forgets it, so each page shows its own default again. */
export function writeTimeRange(projectId: string, choice: TimeChoice, store: Storage | null = storage()) {
  const kept = clean(choice);
  try {
    if (Object.keys(kept).length) store?.setItem(timeRangeStorageKey(projectId), JSON.stringify(kept));
    else store?.removeItem(timeRangeStorageKey(projectId));
  } catch {
    // Storage can be blocked; each page then shows its own default.
  }
}

/**
 * Adds the picked range to a page opened without a range or filters, as from the sidebar. A link that names
 * a range or filters anything keeps showing exactly what it did before.
 */
export function withRememberedTimeRange<Q extends Record<string, string>>(projectId: string, query: Q, store: Storage | null = storage()): Q {
  if (!Object.keys(query).every((key) => LAYOUT_KEYS.has(key))) return query;
  return { ...query, ...readTimeRange(projectId, store) };
}
