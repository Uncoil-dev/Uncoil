import { KeepAnchorRedirect } from "@/components/dashboard/settings/keep-anchor-redirect";
import { settingsHref } from "@/lib/settings-pages";

/** This page now lives inside Settings. Emails and Stripe link to #ai-checks here, so the anchor has to survive. */
export default async function BillingPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { projectId } = await params;
  return <KeepAnchorRedirect to={settingsHref(projectId, "billing", await searchParams)} />;
}
