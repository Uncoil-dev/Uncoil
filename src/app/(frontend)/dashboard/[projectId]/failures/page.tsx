import { FailuresExplorer } from "@/components/dashboard/failures/failures-explorer";

export default async function FailuresPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <FailuresExplorer key={projectId} projectId={projectId} />;
}
