import type { Metadata } from "next";
import { KeepRunStep } from "@/components/onboarding/keep-run-step";

export const metadata: Metadata = { title: "Keep this run" };

export default function OnboardingKeepPage() {
  return <KeepRunStep />;
}
