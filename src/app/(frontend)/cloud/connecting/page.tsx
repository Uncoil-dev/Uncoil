"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Cabinet, CloudFrame, LiveUnitFace } from "@/components/cloud/region-pages";
import { UNCOIL_REGIONS, parseUncoilRegion } from "@/lib/regions";

// Long enough to read which region was picked before the browser moves to it.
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
    // The region select endpoint is a route handler that may redirect to another regional origin,
    // so this needs a full document navigation rather than a client-side route change.
    timers.push(window.setTimeout(() => window.location.assign(new URL(target, window.location.origin).href), HANDOFF_MS));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [intent, next, regionId]);

  const steps = [`Picked ${region.name}`, "Opening the region", "Taking you in"];

  return (
    <CloudFrame>
      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#eceae3]/60">Regional cloud</p>
      <h1 className="mt-4 font-pixel text-[clamp(2.6rem,5.4vw,4.8rem)] leading-[0.9] tracking-[-0.07em]">
        Connecting to {region.name}
      </h1>
      <div className="mt-10 lg:mt-14">
        <Cabinet label="Uncoil cloud · cabinet 01" status={region.hostname}>
          <div className="relative grid min-h-40 gap-6 bg-[#eceae3] p-5 pl-7 text-[#090909] sm:grid-cols-[minmax(0,1fr)_auto] sm:p-6 sm:pl-9">
            <LiveUnitFace region={region} status={`Online · ${region.location}`} accent="bg-[#090909]" />
            <ol role="status" aria-live="polite" className="grid content-center gap-3 font-mono text-[11px] uppercase tracking-[0.16em]">
              {steps.map((label, i) => (
                <li key={label} className={`flex items-center gap-3 transition-opacity duration-300 ${i <= step ? "opacity-100" : "opacity-30"}`}>
                  <span aria-hidden="true" className={`size-2.5 shrink-0 ${i <= step ? "bg-[#090909]" : "border border-[#090909]"}`} />
                  {label}
                </li>
              ))}
            </ol>
          </div>
        </Cabinet>
      </div>
    </CloudFrame>
  );
}
