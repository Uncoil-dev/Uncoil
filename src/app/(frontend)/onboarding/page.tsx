import type { Metadata } from "next";
import { OnboardingEntryRouter } from "@/components/onboarding/onboarding-entry-router";

export const metadata: Metadata = { title: "Set up Uncoil" };

export default function OnboardingIndexPage() {
  return <OnboardingEntryRouter />;
}
