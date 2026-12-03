import { QuickstartGuide } from "@/components/dashboard/quickstart-guide";
import { DashboardTopbar } from "@/components/dashboard/dashboard-topbar";
import { onboardingSteps } from "@/components/onboarding/onboarding-progress";
import { SetupPage, SetupProgress } from "@/components/onboarding/setup-page";
import { SetupScene } from "@/components/onboarding/setup-scene";

export default async function QuickstartPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  return (
    <div className="flex flex-col gap-2">
      <DashboardTopbar />
      <SetupPage
        eyebrow="Setup"
        title="Send your first run"
        purpose="Connect your agent in about two minutes. The page updates the moment Uncoil hears it."
        scene={<SetupScene kind="run" />}
        progress={<SetupProgress steps={onboardingSteps} activeIndex={onboardingSteps.length - 1} />}
      >
        <QuickstartGuide projectId={projectId} />
      </SetupPage>
    </div>
  );
}
