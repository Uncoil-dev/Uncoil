import { redirect } from "next/navigation";

export default async function BatchActionsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(`/dashboard/${projectId}/batch-actions`);
}
