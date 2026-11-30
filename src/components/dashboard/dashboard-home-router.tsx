"use client";

import { BrandLoader } from "@/components/brand/brand-loader";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";

import { NoProjectStart } from "@/components/dashboard/no-project-start";
import { api } from "convex/_generated/api";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { resolveHomeProject } from "@/lib/project-gate-state";

import { readLocalStorage, removeLocalStorage, writeLocalStorage } from "@/lib/safe-storage";

const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

export function DashboardHomeRouter() {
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
    if (!projects) return;

    const { projectId, forgetStored } = resolveHomeProject(
      projects.map((project) => project._id),
      readLocalStorage(LAST_PROJECT_STORAGE_KEY),
    );
    if (forgetStored) removeLocalStorage(LAST_PROJECT_STORAGE_KEY);
    if (!projectId) return;

    writeLocalStorage(LAST_PROJECT_STORAGE_KEY, projectId);
    router.replace(`/dashboard/${projectId}/tracing`);
  }, [auth.status, projects, router]);

  if (auth.status === "error") {
    return <ConvexAuthState mode="error" redirectPath="/dashboard" />;
  }

  if (auth.status === "loading" || (isAuthenticated && projects === undefined)) {
    return <BrandLoader label="Loading your workspace" />;
  }

  if (auth.status === "unauthenticated") {
    return <ConvexAuthState mode="loading" />;
  }

  if (projects?.length) {
    return (
      <div className="px-6 py-6 font-mono text-sm text-black/55">
        Opening project...
      </div>
    );
  }

  return <NoProjectStart />;
}
