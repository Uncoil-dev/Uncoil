"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { RegionMap } from "@/components/cloud/region-map";
import { UNCOIL_REGIONS, parseUncoilRegion } from "@/lib/regions";

// Matches the map's 1.4 s flight, so the hand-off starts once the logo's pixels have landed.
const HANDOFF_MS = 1500;

export default function CloudConnectingPage() {
  const params = useSearchParams();
  const regionId = parseUncoilRegion(params.get("region")) ?? "eu";
  const next = params.get("next") || "/sign-in";
  const intent = params.get("intent") || "build";
  const region = UNCOIL_REGIONS[regionId];
  const [step, setStep] = useState(0);

  useEffect(() => {
    const target = `/api/region/select?region=${encodeURIComponent(regionId)}&next=${encodeURIComponent(next)}&intent=${encodeURIComponent(intent)}`;
    const timers = [300, 900].map((ms, i) => window.setTimeout(() => setStep(i + 1), ms));
    timers.push(window.setTimeout(() => window.location.assign(target), HANDOFF_MS));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [intent, next, regionId]);

  const steps = [`Picked ${region.name}`, `Opening ${region.hostname}`, "Taking you in"];

  return (
    <main className="flex min-h-svh flex-col bg-[#090909] text-[#eceae3]">
      <header className="flex h-16 items-center px-5 md:px-8">
        <BrandLogo />
      </header>
      <div className="flex flex-1 items-center px-5 sm:px-8 md:px-12">
        <div className="relative mx-auto aspect-[180/67] w-full max-w-[min(100%,calc((100svh-18rem)*180/67))] overflow-hidden">
          <RegionMap beacons={[region]} active={region.id} connecting />
        </div>
      </div>
      <div role="status" aria-live="polite" className="mx-auto flex w-full max-w-6xl flex-wrap items-end justify-between gap-6 px-5 pb-10 pt-6 sm:px-8 md:px-12">
        <p className="font-pixel text-[clamp(2.2rem,5vw,4.5rem)] leading-[0.9] tracking-[-0.06em]">
          Connecting to <span className="text-[#f4d44d]">{region.name}</span>
        </p>
        <ol className="grid gap-2 font-mono text-[11px] uppercase tracking-[0.14em]">
          {steps.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 transition-opacity duration-300 ${i <= step ? "opacity-100" : "opacity-30"}`}>
              <span aria-hidden="true" className={`size-2.5 ${i < step ? "bg-[#f4d44d]" : i === step ? "animate-pulse bg-[#fff4b5]" : "bg-[#eceae3]/40"}`} />
              {label}
            </li>
          ))}
        </ol>
      </div>
    </main>
  );
}
