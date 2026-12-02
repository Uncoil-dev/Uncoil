"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";

type RegionOption = { id: string; name: string; shortName: string; hostname: string; location: string };

/** Regions shown greyed out until they open. A name drops off this list once that region is offered. */
const COMING_SOON = ["United States", "Asia", "Japan", "HIPAA"];

/** The region picker: one row per open region, then the regions that are not open yet, greyed out. */
export function RegionOptions({ regions, next, intent }: { regions: RegionOption[]; next: string; intent: "explore" | "build" }) {
  const [pending, setPending] = useState<string | null>(null);
  const comingSoon = COMING_SOON.filter((name) => !regions.some((region) => region.name === name));

  function choose(regionId: string) {
    if (pending) return;
    setPending(regionId);
    const target = `/cloud/connecting?region=${encodeURIComponent(regionId)}&next=${encodeURIComponent(next)}&intent=${intent}`;
    // Show the picked state before the browser may cross to a different regional origin, so a
    // click never appears to do nothing.
    window.setTimeout(() => window.location.assign(target), 120);
  }

  return (
    <ul className="border-t-2 border-[#eceae3]/15">
      {regions.map((region) => (
        <li key={region.id} className="border-b-2 border-[#eceae3]/15 py-3">
          <button
            type="button"
            onClick={() => choose(region.id)}
            disabled={Boolean(pending)}
            aria-describedby="region-note"
            className="group grid w-full grid-cols-[auto_1fr_auto] items-center gap-5 bg-[#f4d44d] px-5 py-5 text-left text-[#090909] transition-colors duration-150 hover:bg-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait sm:px-6"
          >
            <span className="size-3 bg-[#090909]" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-pixel text-3xl leading-none tracking-[-0.05em] sm:text-4xl">{region.name}</span>
              <span className="mt-2 block truncate font-mono text-[11px] uppercase tracking-[0.1em] opacity-75">
                {pending === region.id ? "Connecting…" : `${region.location} · ${region.hostname}`}
              </span>
            </span>
            <ArrowRight className="size-6 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </button>
        </li>
      ))}
      {comingSoon.map((name) => (
        <li key={name} className="grid grid-cols-[auto_1fr_auto] items-center gap-5 border-b-2 border-[#eceae3]/15 px-5 py-4 text-[#eceae3]/40 sm:px-6">
          <span className="size-3 border-2 border-current" aria-hidden="true" />
          <span className="font-pixel text-2xl leading-none tracking-[-0.05em]">{name}</span>
          <span className="font-mono text-[11px] uppercase tracking-[0.12em]">Coming soon</span>
        </li>
      ))}
    </ul>
  );
}
