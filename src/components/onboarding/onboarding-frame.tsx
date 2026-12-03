"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { getStoredOnboardingProjectId } from "@/lib/onboarding-navigation";

const noSubscribe = () => () => {};

/**
 * Steps that work on a project sit inside the dashboard shell, sidebar included. Steps before a
 * project exists have nothing for a sidebar to show, so they get a full-bleed dark page with a slim top bar.
 */
export function OnboardingFrame({ withSidebar, children }: { withSidebar: boolean; children: React.ReactNode }) {
  const projectId = useSyncExternalStore(noSubscribe, getStoredOnboardingProjectId, () => "");
  if (withSidebar) {
    return <DashboardShell preview previewProjectId={projectId || undefined}>{children}</DashboardShell>;
  }
  return (
    <div className="min-h-svh bg-[#101010] font-mono text-[#E6E9EE] selection:bg-[#f4d44d] selection:text-[#090909]">
      <div className="flex h-14 items-center border-b border-[#1F242C] px-4 lg:px-6">
        <Link href="/" aria-label="Uncoil home" className="inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
          <BrandLogo />
        </Link>
      </div>
      {children}
    </div>
  );
}
