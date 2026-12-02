"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BrandLogo } from "@/components/brand-logo";
import { RegionScene } from "@/components/cloud/region-scene";
import { RAISE, WALK } from "@/components/cloud/region-scene-beats";
import { UNCOIL_REGIONS, parseUncoilRegion } from "@/lib/regions";

// The hand-off starts once the robot has reached the region and its flag is up.
const HANDOFF_MS = 1500;
const PACE = ((WALK + RAISE) * 1000) / (HANDOFF_MS - 100);

export default function CloudConnectingPage() {
  const params = useSearchParams();
  const regionId = parseUncoilRegion(params.get("region")) ?? "eu";
  const next = params.get("next") || "/sign-in";
  const intent = params.get("intent") || "build";
  const region = UNCOIL_REGIONS[regionId];
  const [step, setStep] = useState(0);
  const sceneRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const target = `/api/region/select?region=${encodeURIComponent(regionId)}&next=${encodeURIComponent(next)}&intent=${encodeURIComponent(intent)}`;
    const timers = [300, 900].map((ms, i) => window.setTimeout(() => setStep(i + 1), ms));
    timers.push(window.setTimeout(() => window.location.assign(target), HANDOFF_MS));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [intent, next, regionId]);

  const steps = [`Picked ${region.name}`, "Opening the region", "Taking you in"];

  return (
    <main className="flex min-h-svh flex-col bg-[#090909] text-[#eceae3]">
      <header className="flex h-16 items-center border-b border-[#eceae3]/15 px-5 md:px-8">
        <BrandLogo />
      </header>
      <section ref={sceneRef} className="relative isolate flex-1 overflow-hidden">
        <RegionScene count={1} reserve={150} sceneRef={sceneRef} pace={PACE} />
        <div data-clear className="relative w-fit max-w-[44rem] px-5 pt-12 sm:px-10 lg:pt-20 xl:px-14">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#eceae3]/60">{region.location} · {region.hostname}</p>
          <p className="mt-4 font-pixel text-[clamp(2.4rem,6vw,5rem)] leading-[0.9] tracking-[-0.06em]">
            Connecting to <span className="text-[#f4d44d]">{region.name}</span>
          </p>
        </div>
        <ol role="status" aria-live="polite" className="absolute inset-x-0 bottom-0 flex h-[126px] flex-wrap items-start gap-x-10 gap-y-3 px-5 pt-2 font-mono text-[11px] uppercase tracking-[0.14em] sm:px-10 xl:px-14">
          {steps.map((label, i) => (
            <li key={label} className={`flex items-center gap-3 transition-opacity duration-300 ${i <= step ? "opacity-100" : "opacity-30"}`}>
              <span aria-hidden="true" className={`size-2.5 shrink-0 ${i <= step ? "bg-[#f4d44d]" : "bg-[#eceae3]/40"}`} />
              {label}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
