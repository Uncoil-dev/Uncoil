import type { Metadata } from "next";
import { ApiKeyStep } from "@/components/onboarding/api-key-step";
import { OnboardingShell } from "@/components/onboarding/onboarding-shell";

export const metadata: Metadata = { title: "Create an API key · Uncoil" };

export default function OnboardingApiKeyPage() {
  return (
    <OnboardingShell currentStep="api-key">
      <ApiKeyStep />
    </OnboardingShell>
  );
}
