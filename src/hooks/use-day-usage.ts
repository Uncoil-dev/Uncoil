"use client";

import { useEffect, useState } from "react";
import { useLiveRefresh } from "@/hooks/use-live-refresh";
import { dayUsageLevel, type DayUsage } from "@/lib/plan-limits";
import { pollWhileVisible } from "@/lib/poll-while-visible";

export type DayQuota = { day?: DayUsage | null; available?: boolean };

/** False when the counter could not be read. The last known count then stays, so a short outage does not hide the notice. */
export function dayIsKnown(quota: DayQuota | null): quota is DayQuota {
  return quota !== null && quota.available !== false;
}

/**
 * A Free account's spans today, read from the counter that ingest enforces. Null for paid plans, which have no daily
 * cap and make no request, and while it is loading or unknown.
 */
export function useDayUsage(projectId: string | null | undefined, planTier: string | undefined): DayUsage | null {
  const active = projectId && planTier === "free" ? projectId : null;
  const [read, setRead] = useState<{ projectId: string; day: DayUsage | null } | null>(null);
  const [tick, setTick] = useState(0);
  const day = read && read.projectId === active ? read.day : null;
  const near = dayUsageLevel(day) !== "ok";
  useLiveRefresh(active, () => setTick((n) => n + 1));

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    fetch(`/api/projects/${active}/ingest-quota`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((quota: DayQuota | null) => { if (!cancelled && dayIsKnown(quota)) setRead({ projectId: active, day: quota.day ?? null }); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [active, tick]);

  // Refused data does not count as project activity, so near the cap the count is also read every minute. That clears the notice after the reset.
  useEffect(() => (near ? pollWhileVisible(() => setTick((n) => n + 1)) : undefined), [near]);

  return day;
}
