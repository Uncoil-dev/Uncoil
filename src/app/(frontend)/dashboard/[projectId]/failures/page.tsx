import { FirstRunGate } from "@/components/dashboard/first-run-gate";
import { FailuresExplorer } from "@/components/dashboard/failures/failures-explorer";

export default async function FailuresPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <FirstRunGate key={projectId} projectId={projectId} title="No runs to check yet" line="Connect your agent and run it once. When a run fails, the reason shows up here.">
      <FailuresExplorer projectId={projectId} />
    </FirstRunGate>
  );
}
