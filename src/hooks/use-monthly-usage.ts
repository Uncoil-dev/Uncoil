"use client";

import { useEffect, useState } from "react";
import { useConvex, useConvexAuth } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { useLiveRefresh } from "@/hooks/use-live-refresh";

export type MonthlyUsage = FunctionReturnType<typeof api.billing.getMonthlyUsage>;

/**
 * This month's span usage for the plan meter. A live subscription to the meter re-ran the whole month's count
 * on every run write, so a busy project burned a backend call per incoming run for each open tab. This reads it
 * once, then again only when the project's activity mark moves (at most once a minute) or the fallback timer fires.
 */
export function useMonthlyUsage(projectId: string | null | undefined, enabled = true): MonthlyUsage | undefined {
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();
  const [usage, setUsage] = useState<MonthlyUsage | undefined>(undefined);
  const [tick, setTick] = useState(0);
  const active = enabled && isAuthenticated && Boolean(projectId);
  useLiveRefresh(active ? projectId : null, () => setTick((n) => n + 1));

  useEffect(() => {
    if (!active || !projectId) return;
    let cancelled = false;
    convex
      .query(api.billing.getMonthlyUsage, { projectId: projectId as Id<"projects"> })
      .then((next) => { if (!cancelled) setUsage(next); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [convex, active, projectId, tick]);

  return active ? usage : undefined;
}
