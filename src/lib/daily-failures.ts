import { suggestGroupFix, type GroupFix } from "./error-group-fix.ts";

const DAY_MS = 86_400_000;

type DigestGroup = {
  id: string; tool: string; errorType: string; message: string; sample: string;
  count: number; traces: number; users?: number; sampleRunId?: string; resolved?: boolean;
};

/** How a group moved against the day before: first seen yesterday, more errors, fewer, or about the same. */
export type DailyChange = "new" | "up" | "down" | "same";

export type DailyFailure = Omit<DigestGroup, "resolved"> & { previousCount: number; change: DailyChange; fix: GroupFix | null };

export type DailyFailureDigest = { day: string; from: number; to: number; groups: DailyFailure[]; totalGroups: number };

/** Yesterday and the day before as whole UTC days, so every viewer and the daily scan see the same window. */
export function dailyWindows(now = Date.now()) {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return {
    day: new Date(today - DAY_MS).toISOString().slice(0, 10),
    yesterday: { fromMs: today - DAY_MS, toMs: today - 1 },
    before: { fromMs: today - 2 * DAY_MS, toMs: today - DAY_MS - 1 },
  };
}

function changeOf(count: number, previous: number): DailyChange {
  if (previous === 0) return "new";
  // A move of under a quarter, or of fewer than 3 errors, reads as steady, so daily noise is not called a trend.
  if (Math.abs(count - previous) < 3) return "same";
  if (count > previous * 1.25) return "up";
  if (count < previous * 0.75) return "down";
  return "same";
}

/**
 * The failure groups worth a look from yesterday: open groups only, ranked by users hit, then errors, each with
 * the day-before count and a likely fix when a rule matches.
 */
export function dailyFailureDigest(yesterday: DigestGroup[], before: DigestGroup[], window: { day: string; fromMs: number; toMs: number }, limit = 3): DailyFailureDigest {
  const previous = new Map(before.map((group) => [group.id, group.count]));
  const open = yesterday.filter((group) => !group.resolved);
  const groups = [...open]
    .sort((a, b) => (b.users ?? 0) - (a.users ?? 0) || b.count - a.count || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((source) => {
      // Every group here is open, so the resolved flag carries no information.
      const group: DigestGroup = { ...source };
      delete group.resolved;
      const previousCount = previous.get(group.id) ?? 0;
      return { ...group, previousCount, change: changeOf(group.count, previousCount), fix: suggestGroupFix(group) };
    });
  return { day: window.day, from: window.fromMs, to: window.toMs, groups, totalGroups: open.length };
}
