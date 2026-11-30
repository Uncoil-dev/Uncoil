import { redirect } from "next/navigation";
import { legacyRunPath } from "@/lib/legacy-run-query";

export default async function RunDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; runId: string }>;
}) {
  const { projectId, runId } = await params;

  redirect(legacyRunPath(projectId, runId));
}
