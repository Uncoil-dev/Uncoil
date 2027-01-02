"use client";

import { useEffect, useRef, useState } from "react";
import { useConvex, useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { useLiveRefresh, useRefreshOnChange } from "@/hooks/use-live-refresh";
import { tweenCount } from "@/lib/count-tween";
import { readIngestQuota, withCountedSpans } from "@/lib/counted-spans";
import { hasNoSpanCap } from "@/lib/plan-limits";
import { DEMO_PROJECT_ID } from "@/lib/demo/demo-config";

type Usage = FunctionReturnType<typeof api.billing.getMonthlyUsage>;
/** `outsideRuns` is the part of `spans` that is not in the saved runs. */
export type MonthlyUsage = (NonNullable<Usage> & { outsideRuns?: number }) | null;

/** About the time between activity refreshes, so the count keeps moving until the next real number arrives. */
const CLIMB_MS = 55_000;
const TICK_MS = 250;

/**
 * This month's span usage for the plan meter. A live subscription re-ran the whole month's count on every run
 * write, once per open tab. This reads it once, then again only when the project's activity mark moves (at most
 * once a minute) or the fallback timer fires. Between reads the shown count climbs toward the latest number,
 * so the meter still ticks while data arrives without a backend call per tick.
 * A changed plan reads it again at once: at the limit no data comes in, so nothing else would clear "New data paused"
 * for someone who just upgraded.
 */
export function useMonthlyUsage(projectId: string | null | undefined, enabled = true): MonthlyUsage | undefined {
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const [usage, setUsage] = useState<MonthlyUsage | undefined>(undefined);
  const [shown, setShown] = useState<number | null>(null);
  const shownRef = useRef<number | null>(null);
  const [tick, setTick] = useState(0);
  const active = enabled && isAuthenticated && Boolean(projectId);
  useLiveRefresh(active ? projectId : null, () => setTick((n) => n + 1));
  const project = useQuery(api.projects.getProjectById, active && projectId && projectId !== DEMO_PROJECT_ID ? { projectId: projectId as Id<"projects"> } : "skip");
  useRefreshOnChange(project?.planTier, () => setTick((n) => n + 1));

  useEffect(() => {
    if (!active || !projectId) return;
    let cancelled = false;
    convex
      .query(api.billing.getMonthlyUsage, { projectId: projectId as Id<"projects"> })
      // Shown together, or the page would first say there is room left.
      .then(async (next) => {
        const quota = next && !hasNoSpanCap(next.planTier) ? await readIngestQuota(projectId) : undefined;
        if (cancelled) return;
        // When the count cannot be read, the last one stays: the saved runs alone could say there is room while data is refused.
        const unread = quota === null || quota?.available === false;
        setUsage((last) => next && withCountedSpans(next, unread ? last?.spans : quota?.monthSpans));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [convex, active, projectId, tick]);

  const target = usage?.spans;
  useEffect(() => {
    if (target === undefined) return;
    const show = (value: number) => { shownRef.current = value; setShown(value); };
    const from = shownRef.current;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // The first number, a drop (new month) or reduced motion shows at once.
    if (from === null || reduced || from >= target) { show(target); return; }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const next = tweenCount(from, target, Date.now() - startedAt, CLIMB_MS);
      show(next);
      if (next >= target) window.clearInterval(timer);
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [target]);

  if (!active || !usage) return undefined;
  return shown === null ? usage : { ...usage, spans: shown };
}
