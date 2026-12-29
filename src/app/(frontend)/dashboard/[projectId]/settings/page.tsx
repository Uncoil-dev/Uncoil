import { redirect } from "next/navigation";
import { ProjectSettingsPage } from "@/components/dashboard/settings/project-settings-page";
import { movedSettingsHref } from "@/lib/settings-pages";

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const { tab } = await searchParams;
  const moved = movedSettingsHref(projectId, typeof tab === "string" ? tab : null);
  if (moved) redirect(moved);
  return <ProjectSettingsPage projectId={projectId} showFounding={Boolean(process.env.STRIPE_FOUNDING_COUPON_ID)} />;
}
