"use client";

import { useEffect, useState } from "react";
import { onOnboardingDraft } from "@/components/onboarding/onboarding-draft";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";
import { SetupProgress } from "@/components/onboarding/setup-page";

/** The setup progress row. Every step is ticked once the first run arrives. */
export function PixelStepper({ activeIndex }: { activeIndex: number }) {
  const [arrived, setArrived] = useState(false);
  useEffect(() => onOnboardingDraft((draft) => { if (draft.arrived) setArrived(true); }), []);
  return <SetupProgress steps={onboardingSteps} activeIndex={arrived ? onboardingSteps.length : activeIndex} />;
}
