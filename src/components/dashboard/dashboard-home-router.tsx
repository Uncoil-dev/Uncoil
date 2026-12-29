"use client";

import { BrandLoader } from "@/components/brand/brand-loader";
import { useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";

import { HubPage } from "@/components/dashboard/hub/hub-page";
import { DomainJoinOffer } from "@/components/dashboard/domain-join";
import { LatePaymentNotice } from "@/components/dashboard/late-payment-notice";
import { NoProjectStart } from "@/components/dashboard/no-project-start";
import { useProjectAccess } from "@/components/dashboard/project-access";
import { api } from "convex/_generated/api";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { hasDismissedOnboarding } from "@/lib/onboarding-client-state";
import { homePathForProject, needsSetup } from "@/lib/onboarding-navigation";
import { resolveHomeProject } from "@/lib/project-gate-state";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "@/lib/safe-storage";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

/** `showHub` keeps the overview open even for an account with one project (the "All projects" link). */
export function DashboardHomeRouter({ showHub = false }: { showHub?: boolean }) {
  const router = useRouter();
  const auth = useConvexAuthReadiness();
  const isAuthenticated = auth.isAuthenticated;
  // The new project shows up in the list before the start screen has moved on, and would send people past the connect step.
  const [creating, setCreating] = useState(false);
  const projects = useQuery(
    api.projects.getProjectsByUserOrOrg,
    isAuthenticated ? {} : "skip",
  );

  // Only a project that still needs setup depends on the role, so everyone else goes straight on.
  const only = projects?.length === 1 && !showHub ? projects[0] : undefined;
  const waiting = Boolean(only && needsSetup(only, hasDismissedOnboarding()));
  const access = useProjectAccess(only && waiting ? only._id : "");

  useEffect(() => {
    if (auth.status === "unauthenticated") {
      router.replace(`/sign-in?redirect_url=${encodeURIComponent("/dashboard")}`);
      return;
    }
    if (!projects || creating || showHub || projects.length > 1) return;

    const { projectId, forgetStored } = resolveHomeProject(
      projects.map((project) => project._id),
      readLocalStorage(LAST_PROJECT_STORAGE_KEY),
    );
    if (forgetStored) removeLocalStorage(LAST_PROJECT_STORAGE_KEY);
    const project = projects.find((candidate) => candidate._id === projectId);
    if (!project || (waiting && !access.known)) return;

    writeLocalStorage(LAST_PROJECT_STORAGE_KEY, project._id);
    router.replace(homePathForProject(project, hasDismissedOnboarding(), access.canAdmin));
  }, [auth.status, projects, creating, router, showHub, waiting, access.known, access.canAdmin]);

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

  if (projects?.length && !creating) {
    return (
      <div className="px-6 py-6 font-mono text-sm text-black/55">
        Opening project...
      </div>
    );
  }

  return <><LatePaymentNotice /><NoProjectStart onCreating={setCreating} /></>;
}
