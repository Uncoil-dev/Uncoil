import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/settings-pages";

/** This page now lives inside Settings. */
export default async function ProjectManagePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(settingsHref(projectId, "general"));
}
