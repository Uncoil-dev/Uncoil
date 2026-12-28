"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConvexAuthState } from "@/components/auth/convex-auth-state";
import { ConnectAgent } from "@/components/onboarding/connect-agent";
import { EmailSetupCard } from "@/components/onboarding/email-setup-card";
import { FirstRun } from "@/components/onboarding/first-run";
import { LiveWindow } from "@/components/onboarding/live-window";
import { OnboardingEscapeLink } from "@/components/onboarding/onboarding-escape-link";
import { OnboardingStepViewed } from "@/components/onboarding/onboarding-step-viewed";
import { SetupColumns, SetupFrame } from "@/components/onboarding/setup-frame";
import { useLiveProject } from "@/components/onboarding/use-live-project";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { getOneTimeApiKey } from "@/lib/onboarding-client-state";
import { getStoredOnboardingProjectId } from "@/lib/onboarding-navigation";

const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const FALLBACK_PROJECT_NAME = "your-project";

/** The setup page after signing up: connect the agent on the left, watch Uncoil hear it on the right. */
export function InstallStep() {
  const router = useRouter();
  const auth = useConvexAuthReadiness();
  // The key stays in this state after it leaves session storage, so the box keeps its text until the first run takes its place.
  const [stored, setStored] = useState<{ projectId: string; name: string; apiKey: string }>();

  // Session storage is only readable after mount.
  useEffect(() => {
    const id = window.setTimeout(() => setStored({
      projectId: getStoredOnboardingProjectId(),
      name: window.sessionStorage.getItem(PROJECT_NAME_STORAGE_KEY) ?? FALLBACK_PROJECT_NAME,
      apiKey: getOneTimeApiKey(),
    }), 0);
    return () => window.clearTimeout(id);
  }, []);

  const projectId = stored?.projectId ?? "";
  const live = useLiveProject(projectId, { apiKey: stored?.apiKey, ownPage: true });
  const { project } = live;

  // No project in this browser, or one this account cannot see: the entry page picks another or starts a new one.
  const lost = stored !== undefined && auth.status === "authenticated" && (!projectId || project === null);
  const signedOut = auth.status === "unauthenticated";
  const left = useRef(false);
  useEffect(() => {
    if (left.current || (!lost && !signedOut)) return;
    left.current = true;
    router.replace(signedOut ? "/sign-in?redirect_url=/onboarding/install" : "/onboarding");
  }, [lost, signedOut, router]);

  if (auth.status === "error") return <ConvexAuthState mode="error" redirectPath="/onboarding/install" />;

  const arrived = live.settled ? live.run : null;
  return (
    <SetupFrame exit={<Suspense fallback={null}><OnboardingEscapeLink doneProjectId={arrived ? projectId : undefined} /></Suspense>}>
      <OnboardingStepViewed step="install" />
      <SetupColumns
        left={arrived
          ? <FirstRun projectId={projectId} run={arrived} details={live.details} />
          : <ConnectAgent {...live.connect} ready={Boolean(project)} offer={<EmailSetupCard projectId={projectId} />} />}
        right={<LiveWindow name={project?.name ?? stored?.name ?? FALLBACK_PROJECT_NAME} {...live.window} />}
      />
    </SetupFrame>
  );
}
