/** What "Find similar runs" filters Tracing by: the run's first error group when it failed, else its step path. */
export type SimilarFilter = { key: "errorGroup" | "path"; value: string; label: string };

export function pickSimilarFilter(ids: { errorGroup?: string | null; path?: string | null }): SimilarFilter | null {
  if (ids.errorGroup && /^[0-9a-f]{1,16}$/.test(ids.errorGroup)) return { key: "errorGroup", value: ids.errorGroup, label: "Runs that failed the same way" };
  if (ids.path && /^[0-9a-f]{1,16}$/.test(ids.path)) return { key: "path", value: ids.path, label: "Runs that took the same steps" };
  return null;
}
