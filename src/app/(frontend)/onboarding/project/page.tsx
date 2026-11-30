import type { Metadata } from "next";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";
import { ProjectStep } from "@/components/onboarding/project-step";

export const metadata: Metadata = { title: "Create a project · Uncoil" };

export default function OnboardingProjectPage() {
  return (
    <OnboardingShell currentStep="project">
      <ProjectStep />
    </OnboardingShell>
  );
}
