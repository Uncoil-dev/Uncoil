import { FirstRunGate } from "@/components/dashboard/first-run-gate";
import { ProjectDashboardContent } from "@/components/dashboard/project-dashboard-content";
import { SetupBrokeNotice } from "@/components/dashboard/setup-broke-notice";

export default async function ProjectDashboardPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  return (
    <FirstRunGate key={projectId} projectId={projectId} sample notice={<SetupBrokeNotice projectId={projectId} />}
      title="No runs yet" line="Connect your agent and run it once. What broke, what it cost and what to fix first show up here.">
      <ProjectDashboardContent projectId={projectId} />
    </FirstRunGate>
  );
}
