const COLLAPSED_STORAGE_KEY = "uncoil.sidebar.collapsed";
const LEGACY_COLLAPSED_STORAGE_KEY = "uncoil:dashboard-sidebar";

/** Reads the saved sidebar state; storage that is blocked or unavailable (private mode) reads as expanded. */
export function readSidebarCollapsed(): boolean {
  try {
    const stored = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
    if (stored === "true" || stored === "false") return stored === "true";
    return window.localStorage.getItem(LEGACY_COLLAPSED_STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** Saves the sidebar state; a blocked or full storage keeps the in-memory choice for this page. */
export function writeSidebarCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {}
}
