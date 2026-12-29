import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/settings-pages";

export default async function McpCliPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(settingsHref(projectId, "integrations"));
}
