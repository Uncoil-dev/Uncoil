import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/settings-pages";

/** This page now lives inside Settings. */
export default async function ApiKeysPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { projectId } = await params;
  redirect(settingsHref(projectId, "api-keys", await searchParams));
}
