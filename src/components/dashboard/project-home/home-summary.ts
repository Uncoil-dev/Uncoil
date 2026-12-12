import { parseTime } from "@/components/dashboard/tracing/format";

export type HomeStats = { traces: number; errors: number; recovered?: number; totalCostUsd: number; p95DurationMs: number; runningTraces: number };
export type HomeBucket = { bucket: string; traces: number; errors: number; costUsd: number; p95DurationMs: number | null };
export type HomeGroup = { id: string; tool: string; errorType: string; message: string; traces: number; users: number; lastSeen: string; resolved?: boolean };

export type Verdict = { tone: "empty" | "bad" | "ok"; headline: string; detail: string; group?: HomeGroup };

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

export function windowLabel(days: number) {
  return days === 1 ? "in the last 24 hours" : `in the last ${days} days`;
}

/** The one sentence at the top of the project home: is the agent fine, and if not, what to open first. */
export function homeVerdict(stats: HomeStats, groups: HomeGroup[], days: number): Verdict {
  const when = windowLabel(days);
  if (stats.traces === 0) {
    return { tone: "empty", headline: `No runs ${when}.`, detail: "Send a run from your agent and this page shows what broke, what it cost and how slow it was." };
  }
  if (stats.errors === 0) {
    // Runs that hit an error and still finished are not failures, but their errors still show under What broke.
    const recovered = stats.recovered ?? 0;
    const detail = recovered > 0
      ? `${plural(recovered, "run")} hit an error on the way and recovered. What broke below shows where.`
      : groups.length ? "Some steps hit errors, but every run finished. What broke below shows where." : "Nothing failed. The numbers below show cost and speed.";
    return { tone: "ok", headline: `All ${plural(stats.traces, "run")} finished ${when}.`, detail };
  }
  const top = groups[0];
  const failed = `${plural(stats.errors, "run")} failed ${when}.`;
  if (!top) return { tone: "bad", headline: failed, detail: "Open them to see the step where each one broke." };
  const cause = groups.length === 1 || top.traces >= stats.errors
    ? stats.errors === 1 ? "Here is why." : "They share one cause."
    : top.traces * 2 >= stats.errors ? "Most share one cause." : `The biggest cause hit ${plural(top.traces, "run")}.`;
  return { tone: "bad", headline: `${failed} ${cause}`, detail: `${top.tool}: ${top.message}`, group: top };
}

/** Histogram buckets with the empty ones filled in, so the strip shows quiet hours as gaps instead of skipping them. */
export function fillBuckets(buckets: HomeBucket[], bucketSeconds: number, fromMs: number, toMs: number): HomeBucket[] {
  const step = bucketSeconds * 1000;
  if (step <= 0 || toMs <= fromMs) return buckets;
  const byStart = new Map(buckets.map((b) => [Math.floor(parseTime(b.bucket) / step) * step, b]));
  const filled: HomeBucket[] = [];
  for (let t = Math.floor(fromMs / step) * step; t <= toMs && filled.length < 400; t += step) {
    filled.push(byStart.get(t) ?? { bucket: new Date(t).toISOString(), traces: 0, errors: 0, costUsd: 0, p95DurationMs: null });
  }
  return filled;
}

export type HomeLook = "status" | "wall" | "todo";
export const HOME_LOOKS: Array<{ id: HomeLook; name: string }> = [
  { id: "status", name: "What's wrong" },
  { id: "wall", name: "Run wall" },
  { id: "todo", name: "To-do" },
];
export const HOME_LOOK_STORAGE_KEY = "uncoil.home.look";

export function readLook(value: string | null | undefined): HomeLook | null {
  return HOME_LOOKS.some((look) => look.id === value) ? (value as HomeLook) : null;
}

/** Buckets summed per UTC day, oldest first, for the run wall's day columns. */
export function dayColumns(bars: HomeBucket[]) {
  const days = new Map<string, { day: string; traces: number; errors: number }>();
  for (const bar of bars) {
    const day = new Date(parseTime(bar.bucket)).toISOString().slice(0, 10);
    const entry = days.get(day) ?? { day, traces: 0, errors: 0 };
    entry.traces += bar.traces;
    entry.errors += bar.errors;
    days.set(day, entry);
  }
  return [...days.values()];
}

/** Last 24 hours against the 24 hours before, from the same buckets. Null when the window is a day or less, or its buckets are too coarse to split days. */
export function lastDayChange(bars: HomeBucket[], nowMs: number, bucketSeconds: number) {
  if (bucketSeconds > 7200) return null;
  const recent = bars.filter((b) => parseTime(b.bucket) > nowMs - 86_400_000);
  const before = bars.filter((b) => { const t = parseTime(b.bucket); return t <= nowMs - 86_400_000 && t > nowMs - 2 * 86_400_000; });
  if (!before.length || !recent.length) return null;
  const sum = (list: HomeBucket[], key: "traces" | "errors" | "costUsd") => list.reduce((s, b) => s + b[key], 0);
  const slow = (list: HomeBucket[]) => Math.max(0, ...list.map((b) => b.p95DurationMs ?? 0));
  return {
    runs: [sum(before, "traces"), sum(recent, "traces")] as const,
    failed: [sum(before, "errors"), sum(recent, "errors")] as const,
    cost: [sum(before, "costUsd"), sum(recent, "costUsd")] as const,
    slowest: [slow(before), slow(recent)] as const,
  };
}

export type TodoItem = { kind: "broke" | "slower" | "quiet"; title: string; detail: string; filters: Record<string, string> };

/** Worst-first list for the to-do look: each open error group, then a slowdown when the last day got much slower. */
export function todoItems(groups: HomeGroup[], change: ReturnType<typeof lastDayChange>, formatMs: (ms: number) => string): TodoItem[] {
  const items: TodoItem[] = groups.slice(0, 5).map((g) => ({
    kind: "broke",
    title: `${g.tool}: ${g.message}`,
    detail: [plural(g.traces, "run"), g.users ? plural(g.users, "user") : null].filter(Boolean).join(" · "),
    filters: { errorGroup: g.id },
  }));
  if (change && change.slowest[0] > 0 && change.slowest[1] > change.slowest[0] * 1.25) {
    items.push({ kind: "slower", title: `The slowest runs went from ${formatMs(change.slowest[0])} to ${formatMs(change.slowest[1])}`, detail: "last 24 hours against the day before", filters: { sort: "latency", dir: "desc" } });
  }
  if (change && change.runs[0] >= 20 && change.runs[1] < change.runs[0] * 0.3) {
    items.push({ kind: "quiet", title: `Runs dropped from ${change.runs[0].toLocaleString()} to ${change.runs[1].toLocaleString()} a day`, detail: "check that your agent is still sending data", filters: {} });
  }
  return items;
}
