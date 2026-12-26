"use client";

import { useRunArrived } from "@/components/onboarding/arrived-text";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";
import { SetupProgress } from "@/components/onboarding/setup-page";

/** The setup progress row. Every step is ticked once the first run arrives. */
export function PixelStepper({ activeIndex }: { activeIndex: number }) {
  const arrived = useRunArrived();
  return <SetupProgress steps={onboardingSteps} activeIndex={arrived ? onboardingSteps.length : activeIndex} />;
}
