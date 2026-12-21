/** Set to "1" in local storage, in development only, to record cold load marks in the browser timeline. */
export const COLD_LOAD_OPT_IN_KEY = "uncoil.perf.coldLoad";

export type ColdLoadMilestone = "waiting-for-auth" | "project-ready" | "list-requested" | "first-rows-committed";

/** Adds a local performance mark once per page load. Marks carry no identifiers and nothing leaves the browser. */
export function markColdLoad(milestone: ColdLoadMilestone) {
  if (process.env.NODE_ENV !== "development" || typeof window === "undefined") return;
  try {
    if (window.localStorage.getItem(COLD_LOAD_OPT_IN_KEY) !== "1") return;
    const name = `uncoil:nav:${milestone}`;
    if (performance.getEntriesByName(name).length) return;
    performance.mark(name);
  } catch {}
}
