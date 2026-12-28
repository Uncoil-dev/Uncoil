import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";

// The failed runs handed to a coding agent in this browser, newest first, so the page can show what the runs after that did.
const FIXES_STORAGE = "uncoil.fixes";
export const MAX_FIXES = 20;

/** `after` is when the newest run with the same name had started, by the clock of the machine that sent it. */
export type Fix = { projectId: string; runId: string; after: number };

function readFixes(): Fix[] {
  try {
    const value: unknown = JSON.parse(readLocalStorage(FIXES_STORAGE) ?? "[]");
    return Array.isArray(value) ? value.filter((fix): fix is Fix => typeof fix?.runId === "string" && typeof fix.projectId === "string" && Number.isFinite(fix.after)) : [];
  } catch { return []; }
}

const sameRun = (a: Pick<Fix, "projectId" | "runId">) => (b: Fix) => a.projectId === b.projectId && a.runId === b.runId;

export const fixAfter = (run: Pick<Fix, "projectId" | "runId">): number | null => readFixes().find(sameRun(run))?.after ?? null;

export function rememberFix(fix: Fix) {
  writeLocalStorage(FIXES_STORAGE, JSON.stringify([fix, ...readFixes().filter((item) => !sameRun(fix)(item))].slice(0, MAX_FIXES)));
}
