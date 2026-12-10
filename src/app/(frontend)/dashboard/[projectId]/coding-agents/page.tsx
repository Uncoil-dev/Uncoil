import { CodingAgentsHome } from "@/components/dashboard/coding-agents/coding-agents-home";

export default async function CodingAgentsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <CodingAgentsHome projectId={projectId} />;
}
