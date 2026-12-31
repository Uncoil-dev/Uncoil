"use client";

import { ConnectAgent } from "@/components/onboarding/connect-agent";
import { EmailSetupCard } from "@/components/onboarding/email-setup-card";
import { FirstRun } from "@/components/onboarding/first-run";
import { LiveWindow } from "@/components/onboarding/live-window";
import { SetupColumns } from "@/components/onboarding/setup-frame";
import { useLiveProject } from "@/components/onboarding/use-live-project";

/**
 * The setup page inside the dashboard. It never has the one-time key, so its prompt signs in instead. A project that
 * already has runs keeps the setup steps, because people connect a second agent here.
 */
export function QuickstartGuide({ projectId }: { projectId: string }) {
  const { project, run, settled, details, window: live, connect } = useLiveProject(projectId, { ownPage: false });
  return (
    <SetupColumns
      left={settled && run ? <FirstRun projectId={projectId} run={run} details={details} /> : <ConnectAgent {...connect} offer={<EmailSetupCard projectId={projectId} />} />}
      right={<LiveWindow name={project?.name ?? ""} {...live} />}
    />
  );
}
