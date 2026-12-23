"use client";

import { BrandLoader } from "@/components/brand/brand-loader";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";

import { HubPage } from "@/components/dashboard/hub/hub-page";
import { DomainJoinOffer } from "@/components/dashboard/domain-join";
import { LatePaymentNotice } from "@/components/dashboard/late-payment-notice";
import { NoProjectStart } from "@/components/dashboard/no-project-start";
import { api } from "convex/_generated/api";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { hasDismissedOnboarding } from "@/lib/onboarding-client-state";
import { homePathForProject } from "@/lib/onboarding-navigation";
import { resolveHomeProject } from "@/lib/project-gate-state";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "@/lib/safe-storage";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

/** `showHub` keeps the overview open even for an account with one project (the "All projects" link). */
export function DashboardHomeRouter({ showHub = false }: { showHub?: boolean }) {
  const router = useRouter();
  const auth = useConvexAuthReadiness();
  const isAuthenticated = auth.isAuthenticated;
  const projects = useQuery(
    api.projects.getProjectsByUserOrOrg,
    isAuthenticated ? {} : "skip",
  );

  useEffect(() => {
    if (auth.status === "unauthenticated") {
      router.replace(`/sign-in?redirect_url=${encodeURIComponent("/dashboard")}`);
      return;
    }
    if (!projects || showHub || projects.length > 1) return;

    const { projectId, forgetStored } = resolveHomeProject(
      projects.map((project) => project._id),
      readLocalStorage(LAST_PROJECT_STORAGE_KEY),
    );
    if (forgetStored) removeLocalStorage(LAST_PROJECT_STORAGE_KEY);
    const project = projects.find((candidate) => candidate._id === projectId);
    if (!project) return;

    writeLocalStorage(LAST_PROJECT_STORAGE_KEY, project._id);
    router.replace(homePathForProject(project, hasDismissedOnboarding()));
  }, [auth.status, projects, router, showHub]);

  if (auth.status === "error") {
    return <ConvexAuthState mode="error" redirectPath="/dashboard" />;
  }

  if (auth.status === "loading" || (isAuthenticated && projects === undefined)) {
    return <BrandLoader label="Loading your workspace" />;
  }

  if (auth.status === "unauthenticated") {
    return <ConvexAuthState mode="loading" />;
  }

  if (projects && (showHub ? projects.length > 0 : projects.length > 1)) {
    // The join-your-team card lived on the old workspaces page; the project list is where people land instead.
    return <><LatePaymentNotice /><div className="px-6 pt-4 empty:hidden"><DomainJoinOffer /></div><HubPage projects={projects} /></>;
  }

  if (projects?.length) {
    return (
      <div className="px-6 py-6 font-mono text-sm text-black/55">
        Opening project...
      </div>
    );
  }

  return <><LatePaymentNotice /><NoProjectStart /></>;
}
