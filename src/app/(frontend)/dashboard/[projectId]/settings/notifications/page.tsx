import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/settings-pages";

export default async function ProjectNotificationsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(settingsHref(projectId, "integrations"));
}
