"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";

import { SETUP_LINK } from "@/components/onboarding/setup-frame";
import { clearReturnPath, dismissOnboarding, getReturnPath, setReturnPath, subscribeToOneTimeApiKey } from "@/lib/onboarding-client-state";

const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";

const readProjectId = () => window.sessionStorage.getItem(PROJECT_ID_STORAGE_KEY) ?? "";
const readNothing = () => "";

/** The one way out of setup. Before a run it skips setup, or goes back to where the person came from. With `doneProjectId` it opens that project. */
export function OnboardingEscapeLink({ doneProjectId }: { doneProjectId?: string }) {
  const router = useRouter();
  const updateProgress = useMutation(api.projects.updateOnboardingProgress);
  const searchParams = useSearchParams();
  const projectId = useSyncExternalStore(subscribeToOneTimeApiKey, readProjectId, readNothing);
  const returnPath = useSyncExternalStore(subscribeToOneTimeApiKey, getReturnPath, readNothing);

  useEffect(() => {
    const from = searchParams.get("from");
    if (from) setReturnPath(from);
  }, [searchParams]);

  if (doneProjectId) return <Link href={`/dashboard/${doneProjectId}/tracing`} className={SETUP_LINK}>Go to dashboard</Link>;

  function leaveOnboarding() {
    dismissOnboarding();
    if (projectId) void updateProgress({ projectId: projectId as Id<"projects">, dismissed: true }).catch(() => undefined);
    if (returnPath) clearReturnPath();
    router.push(returnPath || (projectId ? `/dashboard/${projectId}/tracing` : "/dashboard"));
  }

  return <button type="button" onClick={leaveOnboarding} className={SETUP_LINK}>{returnPath ? "Back" : "Skip setup"}</button>;
}
