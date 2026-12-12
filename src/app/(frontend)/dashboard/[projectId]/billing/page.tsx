import { AdminShell } from "@/components/dashboard/project-admin-shell";
import { PageTitle } from "@/components/dashboard/page-title";
import { BillingPlan } from "@/components/dashboard/billing-plan";
import { UsageMeter } from "@/components/dashboard/usage-meter";
import { FoundingCard } from "@/components/dashboard/founding-card";
import { PaymentReceived } from "@/components/dashboard/payment-received";
import { IngestQuotaCard } from "@/components/dashboard/ingest-quota-card";
import { DailyUsageChart } from "@/components/dashboard/daily-usage-chart";
import { AiChecksBilling } from "@/components/dashboard/ai-checks-billing";

export default async function BillingPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { projectId } = await params;
  const { checkout } = await searchParams;

  return (
    <div className="flex min-h-svh flex-col gap-6 bg-[#0B0D10]">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#1F242C] px-4 py-2">
        <PageTitle>Billing</PageTitle>
        <p className="hidden text-xs text-[#6B7380] md:block">Your usage this month, your plan and your AI checks.</p>
      </header>

      <AdminShell projectId={projectId} active="billing">
        {checkout === "success" && <PaymentReceived projectId={projectId} />}
        {process.env.STRIPE_FOUNDING_COUPON_ID && <FoundingCard />}
        <UsageMeter projectId={projectId} />
        <DailyUsageChart projectId={projectId} />
        <IngestQuotaCard projectId={projectId} />
        <BillingPlan projectId={projectId} />
        <AiChecksBilling projectId={projectId} />
      </AdminShell>
    </div>
  );
}
