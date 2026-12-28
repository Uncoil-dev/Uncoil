import { DashboardTopbar } from "@/components/dashboard/dashboard-topbar";
import { QuickstartGuide } from "@/components/dashboard/quickstart-guide";
import { SkipSetupLink } from "@/components/onboarding/skip-setup-link";

export default async function QuickstartPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  return (
    <div className="flex flex-col">
      <DashboardTopbar />
      <div className="px-4 pb-6 font-sans lg:px-6">
        <div className="flex h-9 items-center justify-end"><SkipSetupLink projectId={projectId} /></div>
        <QuickstartGuide projectId={projectId} />
      </div>
    </div>
  );
}
