import type { Metadata } from "next";
import { InstallStep } from "@/components/onboarding/install-step";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";

export const metadata: Metadata = { title: "Install the SDK · Uncoil" };

export default function OnboardingInstallPage() {
  return (
    <OnboardingShell currentStep="install">
      <InstallStep />
    </OnboardingShell>
  );
}
