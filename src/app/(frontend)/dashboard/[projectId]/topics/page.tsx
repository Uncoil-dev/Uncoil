import { FirstRunGate } from "@/components/dashboard/first-run-gate";
import { TopicsExplorer } from "@/components/dashboard/topics/topics-explorer";

export default async function TopicsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <FirstRunGate key={projectId} projectId={projectId} title="No topics yet" line="Connect your agent and run it once. What people ask it for shows up here, in groups.">
      <TopicsExplorer projectId={projectId} />
    </FirstRunGate>
  );
}
