"use client";

import { useEffect, useState } from "react";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { readIngestQuota, withCountedSpans } from "@/lib/counted-spans";
import { hasNoSpanCap } from "@/lib/plan-limits";

/** The account's usage with the count that new data is refused on, read through a project on the same plan. */
export function useCountedUsage<T extends { spans: number; planTier: string; billingProjectId: string | null }>(usage: T | null | undefined) {
  const projectId = usage && !hasNoSpanCap(usage.planTier) ? usage.billingProjectId : null;
  const [read, setRead] = useState<{ projectId: string; spans: number | null } | null>(null);
  const [tick, setTick] = useState(0);
  useLiveRefresh(projectId, () => setTick((n) => n + 1));

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    void readIngestQuota(projectId).then((quota) => {
      if (!cancelled && typeof quota?.monthSpans === "number") setRead({ projectId, spans: quota.monthSpans });
    });
    return () => { cancelled = true; };
  }, [projectId, tick]);

  return usage && withCountedSpans(usage, read && read.projectId === projectId ? read.spans : null);
}
