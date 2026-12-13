import { redirect } from "next/navigation";

/** This page now lives inside Settings. */
export default async function ProjectManagePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(`/dashboard/${projectId}/settings`);
}
