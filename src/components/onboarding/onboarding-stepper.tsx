"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { onOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";

/** The setup rail: done steps are ticked, the current one is filled, the rest are outlined. Everything is ticked once the first run arrives. */
export function PixelStepper({ activeIndex }: { activeIndex: number }) {
  const [arrived, setArrived] = useState(false);
  useEffect(() => onOnboardingDraft((draft) => { if (draft.arrived) setArrived(true); }), []);
  const index = arrived ? onboardingSteps.length : activeIndex;
  return (
    <ol className="flex w-full items-start gap-2" aria-label="Setup progress">
      {onboardingSteps.map((step, i) => {
        const done = i < index;
        const active = i === index;
        return (
          <li key={step.id} className="min-w-0 flex-1" aria-current={active ? "step" : undefined}>
            <div className={`h-1.5 ${done || active ? "bg-[#090909]" : "bg-[#090909]/20"}`} />
            <p className={`mt-2 flex items-start gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] ${active ? "font-bold text-[#090909]" : done ? "text-[#090909]" : "text-[#090909]/65"}`}>
              <span aria-hidden="true" className={`inline-flex size-4 shrink-0 items-center justify-center text-[10px] ${done ? "bg-[#090909] text-[#f4d44d]" : active ? "bg-[#f4d44d] text-[#090909] outline outline-1 outline-[#090909]" : "outline outline-1 outline-[#090909]/40"}`}>
                {done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 leading-tight">{step.label}<span className="sr-only">{done ? " (done)" : active ? " (current)" : ""}</span></span>
            </p>
          </li>
        );
      })}
    </ol>
  );
}
