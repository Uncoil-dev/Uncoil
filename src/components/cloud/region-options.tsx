"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { RegionMap } from "./region-map";
import { toMapCell, MAP_H, MAP_W } from "./world-mask";

type RegionOption = { id: string; name: string; shortName: string; hostname: string; location: string; infrastructure: string; lat: number; lon: number };

/** The region picker: the pixel world with a beacon per region, and a card per region under it. */
export function RegionOptions({ regions, next, intent }: { regions: RegionOption[]; next: string; intent: "explore" | "build" }) {
  const [pending, setPending] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const active = pending ?? hovered ?? regions[0]?.id ?? null;

  function choose(regionId: string) {
    if (pending) return;
    setPending(regionId);
    const target = `/cloud/connecting?region=${encodeURIComponent(regionId)}&next=${encodeURIComponent(next)}&intent=${intent}`;
    // Show the picked state before the browser may cross to a different regional origin, so a
    // click never appears to do nothing.
    window.setTimeout(() => window.location.assign(target), 120);
  }

  const point = (id: string) => ({ onMouseEnter: () => setHovered(id), onMouseLeave: () => setHovered(null), onFocus: () => setHovered(id), onBlur: () => setHovered(null) });

  return (
    <div>
      <div className="relative mx-auto aspect-[180/67] w-full max-w-[min(100%,calc((100svh-30rem)*180/67))] min-w-0 overflow-hidden">
        <RegionMap beacons={regions} active={active} />
        {regions.map((region) => {
          const c = toMapCell(region.lat, region.lon);
          return (
            <button
              key={region.id}
              type="button"
              tabIndex={-1}
              onClick={() => choose(region.id)}
              {...point(region.id)}
              className="absolute -translate-y-[160%] translate-x-6 border-2 border-[#090909] bg-[#f4d44d] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#090909] max-sm:hidden"
              style={{ left: `${(c.x / MAP_W) * 100}%`, top: `${(c.y / MAP_H) * 100}%` }}
            >
              {region.shortName} · {region.location}
            </button>
          );
        })}
      </div>

      <ul className="mx-auto mt-6 grid max-w-6xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {regions.map((region) => {
          const on = active === region.id;
          return (
            <li key={region.id}>
              <button
                type="button"
                onClick={() => choose(region.id)}
                disabled={Boolean(pending)}
                aria-describedby="region-note"
                {...point(region.id)}
                className={`group grid w-full grid-cols-[auto_1fr_auto] items-center gap-4 border-2 p-4 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f4d44d] disabled:cursor-wait ${on ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909]" : "border-[#eceae3]/25 text-[#eceae3]"}`}
              >
                <span className={`inline-flex size-14 items-center justify-center font-pixel text-2xl ${on ? "bg-[#090909] text-[#f4d44d]" : "bg-[#eceae3] text-[#090909]"}`}>{region.shortName}</span>
                <span className="min-w-0">
                  <span className="block font-pixel text-3xl leading-none tracking-[-0.05em]">{region.name}</span>
                  <span className="mt-2 block truncate font-mono text-[11px] uppercase tracking-[0.1em] opacity-70">
                    {pending === region.id ? "Connecting…" : `${region.location} · ${region.hostname}`}
                  </span>
                </span>
                <ArrowRight className="size-5 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
