"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";

interface FailOpenData {
  totalOrchestrations: number;
  failOpenCount: number;
  failOpenRate: number;
  elevated: boolean;
}

export function FailOpenAlert({ projectId }: { projectId: string }) {
  const [data, setData] = useState<FailOpenData | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(
          `/api/orchestration-failopen?projectId=${projectId}&days=7`
        );
        if (res.ok) {
          setData(await res.json());
        }
      } catch {
        // silent
      }
    };
    load();
  }, [projectId]);

  if (!data || data.totalOrchestrations === 0) return null;

  if (!data.elevated) return null;

  return (
    <div role="status" className="flex items-center gap-3 border border-[#1F242C] bg-[#0E1115] px-3 py-2.5 text-[13px] shadow-[inset_3px_0_0_#F4D44D]">
      <AlertTriangle className="h-4 w-4 shrink-0 text-[#E6E9EE]" aria-hidden />
      <span className="text-[#C9CED6]">
        <span className="font-mono text-[#E6E9EE]">
          {(data.failOpenRate * 100).toFixed(1)}%
        </span>{" "}
        of orchestrated calls fell through ({data.failOpenCount}/
        {data.totalOrchestrations}) in the last 7 days. The cost ceiling check
        endpoint may be unreachable.
      </span>
    </div>
  );
}
