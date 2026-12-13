import { redirect } from "next/navigation";
import { settingsTabHref } from "@/features/dashboard-workspace/settings-tabs";

/** This page now lives inside Settings. */
export default async function BillingPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { projectId } = await params;
  redirect(settingsTabHref(projectId, "Billing", await searchParams));
}
