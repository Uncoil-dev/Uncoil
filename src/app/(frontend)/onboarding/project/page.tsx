import type { Metadata } from "next";
import { OnboardingStepViewed } from "@/components/onboarding/onboarding-step-viewed";
import { ProjectStep } from "@/components/onboarding/project-step";

export const metadata: Metadata = { title: "Name your project" };

export default function OnboardingProjectPage() {
  return (
    <>
      <OnboardingStepViewed step="project" />
      <ProjectStep />
    </>
  );
}
