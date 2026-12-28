import type { Metadata } from "next";
import { InstallStep } from "@/components/onboarding/install-step";

export const metadata: Metadata = { title: "Connect your agent · Uncoil" };

export default function OnboardingInstallPage() {
  return <InstallStep />;
}
