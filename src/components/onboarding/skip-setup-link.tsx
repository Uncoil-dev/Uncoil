"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";

import { useProjectAccess } from "@/components/dashboard/project-access";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { needsSetup } from "@/lib/onboarding-navigation";

/** Leaves the setup guide for good: the choice is saved on the project, so the dashboard opens on Tracing on every device. */
export function SkipSetupLink({ projectId }: { projectId: string }) {
  const router = useRouter();
  const project = useQuery(api.projects.getProjectById, { projectId: projectId as Id<"projects"> });
  const { canAdmin } = useProjectAccess(projectId);
  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const [failed, setFailed] = useState(false);
  if (!project || !canAdmin || !needsSetup(project, false)) return null;

  async function skip() {
    setFailed(false);
    try {
      await updateProgress({ projectId: projectId as Id<"projects">, dismissed: true });
      router.push(`/dashboard/${projectId}/tracing`);
    } catch {
      setFailed(true);
    }
  }

  return (
    <button type="button" onClick={skip} className="-my-3 inline-flex min-h-11 items-center font-mono text-[11px] uppercase tracking-[0.12em] !text-[#B8BEC9] underline-offset-4 outline-none hover:!text-[#E6E9EE] hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f4d44d]">
      {failed ? "Could not skip. Try again" : "Skip setup"}
    </button>
  );
}
