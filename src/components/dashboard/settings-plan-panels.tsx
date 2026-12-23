"use client";

import { useSearchParams } from "next/navigation";
import { AiChecksBilling } from "@/components/dashboard/ai-checks-billing";
import { BillingPlan } from "@/components/dashboard/billing-plan";
import { DailyUsageChart } from "@/components/dashboard/daily-usage-chart";
import { FoundingCard } from "@/components/dashboard/founding-card";
import { IngestQuotaCard } from "@/components/dashboard/ingest-quota-card";
import { PaymentReceived } from "@/components/dashboard/payment-received";
import { UsageMeter } from "@/components/dashboard/usage-meter";

/** Settings > Billing: the plan, AI checks, and the thank-you note after Stripe sends people back. */
export function BillingSettings({ projectId, showFounding }: { projectId: string; showFounding: boolean }) {
  const checkout = useSearchParams().get("checkout");
  return (
    <div className="settings-embed space-y-6">
      {checkout === "success" && <PaymentReceived projectId={projectId} />}
      {showFounding && checkout !== "success" && <FoundingCard projectId={projectId} />}
      <BillingPlan projectId={projectId} />
      <AiChecksBilling projectId={projectId} />
    </div>
  );
}

/** Settings > Usage: spans used this month, the daily chart and the ingest rate. */
export function UsageSettings({ projectId }: { projectId: string }) {
  return (
    <div className="settings-embed space-y-6">
      <UsageMeter projectId={projectId} />
      <DailyUsageChart projectId={projectId} />
      <IngestQuotaCard projectId={projectId} />
    </div>
  );
}
