"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";

export type RegionOption = { id: string; name: string; shortName: string; hostname: string; location: string };

/** Regions shown greyed out until they open. A name drops off this list once that region is offered. */
const COMING_SOON = ["United States", "Asia", "Japan", "HIPAA"];

export function comingSoon(regions: readonly RegionOption[]) {
  return COMING_SOON.filter((name) => !regions.some((region) => region.name === name));
}

/** Picking a region: shows the picked state, then hands over to the connecting screen. */
export function useChoose(next: string, intent: "explore" | "build") {
  const [pending, setPending] = useState<string | null>(null);
  function choose(regionId: string) {
    if (pending) return;
    setPending(regionId);
    const target = `/cloud/connecting?region=${encodeURIComponent(regionId)}&next=${encodeURIComponent(next)}&intent=${intent}`;
    // Show the picked state before the browser may cross to a different regional origin, so a
    // click never appears to do nothing.
    window.setTimeout(() => window.location.assign(target), 120);
  }
  return { pending, choose };
}

/** The open region's button: the one yellow thing on the step. */
export function RegionButton({ region, pending, onChoose, compact = false }: { region: RegionOption; pending: string | null; onChoose: (id: string) => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => onChoose(region.id)}
      disabled={Boolean(pending)}
      aria-describedby="region-note"
      className={`group grid w-full grid-cols-[1fr_auto] items-center gap-4 border-2 border-[#090909] bg-[#f4d44d] text-left text-[#090909] shadow-[6px_6px_0_0_var(--region-shadow,#eceae3)] transition-[transform,box-shadow] duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[8px_8px_0_0_var(--region-shadow,#eceae3)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait ${compact ? "px-4 py-3" : "px-5 py-5 sm:px-6"}`}
    >
      <span className="min-w-0">
        <span className={`block font-pixel leading-none tracking-[-0.05em] ${compact ? "text-2xl" : "text-3xl sm:text-4xl"}`}>{region.name}</span>
        <span className="mt-2 block truncate font-mono text-[11px] uppercase tracking-[0.1em] opacity-75">
          {pending === region.id ? "Connecting…" : `${region.location} · ${region.hostname}`}
        </span>
      </span>
      <ArrowRight className="size-6 transition-transform group-hover:translate-x-1" aria-hidden="true" />
    </button>
  );
}

/** The region picker as a list: one button per open region, then the regions not open yet, greyed out. */
export function RegionOptions({ regions, next, intent, tone = "dark" }: { regions: RegionOption[]; next: string; intent: "explore" | "build"; tone?: "dark" | "cream" }) {
  const { pending, choose } = useChoose(next, intent);
  const rule = tone === "dark" ? "border-[#eceae3]/15" : "border-[#090909]/15";
  const muted = tone === "dark" ? "text-[#eceae3]/40" : "text-[#090909]/40";

  return (
    <ul className={`border-t-2 ${rule}`}>
      {regions.map((region) => (
        <li key={region.id} className={`border-b-2 ${rule} py-4 pr-2`}>
          <RegionButton region={region} pending={pending} onChoose={choose} />
        </li>
      ))}
      {comingSoon(regions).map((name) => (
        <li key={name} className={`grid grid-cols-[auto_1fr_auto] items-center gap-5 border-b-2 ${rule} px-5 py-4 ${muted} sm:px-6`}>
          <span className="size-3 border-2 border-current" aria-hidden="true" />
          <span className="font-pixel text-2xl leading-none tracking-[-0.05em]">{name}</span>
          <span className="font-mono text-[11px] uppercase tracking-[0.12em]">Coming soon</span>
        </li>
      ))}
    </ul>
  );
}
