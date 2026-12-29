"use client";

import { useEffect, useState } from "react";
import { SettingsRow } from "@/components/dashboard/settings/settings-ui";
import { LimitBar } from "@/components/dashboard/settings/settings-visuals";
import { useLiveRefresh } from "@/hooks/use-live-refresh";

interface IngestQuota {
  used: number;
  limit: number;
  remaining: number;
  resetSeconds: number;
  windowSeconds: number;
  available: boolean;
}

/** How fast this project may send, and how much of the last minute is used. */
export function IngestQuotaRow({ projectId }: { projectId: string }) {
  const [quota, setQuota] = useState<IngestQuota | null>(null);
  const [error, setError] = useState(false);
  const [liveTick, setLiveTick] = useState(0);
  useLiveRefresh(projectId, () => setLiveTick((n) => n + 1));

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(`/api/projects/${projectId}/ingest-quota`, { cache: "no-store" });
        if (!res.ok) throw new Error("Failed to load ingest quota");
        const data = (await res.json()) as IngestQuota;
        if (!cancelled) {
          setQuota(data);
          setError(false);
        }
      } catch {
        if (!cancelled) setError(true);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [projectId, liveTick]);

  return (
    <SettingsRow
      name="Sending speed"
      text="Spans accepted per rolling 60 seconds. Above it, requests get HTTP 429. An OpenTelemetry batch that starts below the limit is saved whole, and the extra spans are taken from the next minutes."
    >
      {quota?.available ? <LimitBar used={quota.used} limit={quota.limit} label="Spans sent in the last minute" /> : <span className="text-[13px] text-[#8B93A1]">{error || quota ? "Can't be read right now" : "…"}</span>}
    </SettingsRow>
  );
}
