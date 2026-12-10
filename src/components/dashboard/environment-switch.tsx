"use client";

import { useEffect, useState } from "react";
import { environmentChoices, writeEnvironment } from "@/lib/dashboard-environment";

type Listed = { value: string; runs: number };

/**
 * One environment picker for Tracing and Costs (Sessions has its own with session counts). The pick
 * is remembered per project, so the next page opens on the same environment.
 */
export function EnvironmentSwitch({ projectId, value, onChange, className = "" }: { projectId: string; value: string; onChange: (environment: string) => void; className?: string }) {
  const [listed, setListed] = useState<Listed[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}/environments`, { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : { environments: [] }))
      .then((body: { environments?: Listed[] }) => setListed(Array.isArray(body.environments) ? body.environments : []))
      .catch(() => {});
    return () => controller.abort();
  }, [projectId]);
  return (
    <label className={`relative flex h-8 items-center gap-1.5 rounded-md border border-[#262C35] pl-2.5 pr-7 text-xs text-[#C9CED6] focus-within:border-[#F4D44D] hover:border-[#4A5260] ${className}`}>
      <span aria-hidden="true" className={`size-1.5 shrink-0 ${value ? "bg-[#F4D44D]" : "bg-[#6B7380]"}`} />
      <span className="sr-only">Environment</span>
      <select
        aria-label="Environment"
        value={value}
        onChange={(event) => onChange(writeEnvironment(projectId, event.target.value))}
        className="h-full max-w-[160px] cursor-pointer appearance-none truncate bg-transparent text-xs text-[#E6E9EE] outline-none"
      >
        <option value="">All environments</option>
        {environmentChoices(listed, value).map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute right-2 size-3.5 text-[#8B93A1]" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
    </label>
  );
}
