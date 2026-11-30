import { redirect } from "next/navigation";

import { onboardingWaitingTarget } from "@/lib/onboarding-redirect";

// The waiting screen is part of "Send your first run" now. Old links go to the
// project's tracing page when they name one, otherwise to the install step.
export default async function OnboardingWaitingPage({
  searchParams,
}: {
  searchParams: Promise<{ projectId?: string | string[] }>;
}) {
  const { projectId } = await searchParams;
  redirect(onboardingWaitingTarget(projectId));
}
