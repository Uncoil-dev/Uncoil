"use client";

import { useSyncExternalStore } from "react";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getStoredOnboardingProjectId } from "@/lib/onboarding-navigation";

const noSubscribe = () => () => {};

/** Every setup step sits inside the dashboard shell, sidebar included, so setup looks like the product it leads into. */
export function OnboardingFrame({ children }: { children: React.ReactNode }) {
  const projectId = useSyncExternalStore(noSubscribe, getStoredOnboardingProjectId, () => "");
  return <DashboardShell preview previewProjectId={projectId || undefined}>{children}</DashboardShell>;
}
