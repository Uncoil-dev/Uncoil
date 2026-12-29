"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { AiChecksBilling } from "@/components/dashboard/ai-checks-billing";
import { BillingPlan } from "@/components/dashboard/billing-plan";
import { DailyUsageChart } from "@/components/dashboard/daily-usage-chart";
import { FoundingCard } from "@/components/dashboard/founding-card";
import { AccountPlanBar } from "@/components/dashboard/hub/account-plan-bar";
import { IngestQuotaRow } from "@/components/dashboard/ingest-quota-card";
import { PaymentReceived } from "@/components/dashboard/payment-received";
import { useProjectAccess } from "@/components/dashboard/project-access";
import { SettingsBlock, SettingsRow } from "./settings-ui";
import { LimitBar } from "./settings-visuals";

/** The plan and everything it limits, on one page: spans, spans per day, AI checks, kept runs and sending speed. */
export function BillingAndUsage({ projectId, projectName, showFounding }: { projectId: string; projectName: string; showFounding: boolean }) {
  const checkout = useSearchParams().get("checkout");
  const { canPay, known } = useProjectAccess(projectId);
  const kept = useQuery(api.keptRuns.keptRunUsage, { projectId: projectId as Id<"projects"> });
  // Someone else pays for this project, so the person's own plan comes first and the project's is named as such.
  const paidByOther = known && !canPay;

  // Links from emails and Stripe point at the AI checks, which load after the page.
  useEffect(() => {
    if (window.location.hash !== "#ai-checks") return;
    const show = () => document.getElementById("ai-checks")?.scrollIntoView({ block: "start" });
    show();
    // The blocks above it grow while they load. Stop following once the person scrolls or everything had time to arrive.
    const page = document.getElementById("billing-and-usage");
    const watch = new ResizeObserver(show);
    if (page) watch.observe(page);
    const stop = () => watch.disconnect();
    const timer = window.setTimeout(stop, 4000);
    window.addEventListener("wheel", stop, { once: true, passive: true });
    window.addEventListener("touchmove", stop, { once: true, passive: true });
    window.addEventListener("keydown", stop, { once: true });
    return () => {
      stop();
      window.clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
      window.removeEventListener("keydown", stop);
    };
  }, []);

  return (
    <div id="billing-and-usage" className="grid grid-cols-[minmax(0,1fr)] gap-7">
      {checkout === "success" ? <PaymentReceived projectId={projectId} /> : null}
      {showFounding && checkout !== "success" ? <FoundingCard projectId={projectId} /> : null}
      {paidByOther ? <div className="pt-3"><AccountPlanBar /></div> : null}
      <BillingPlan projectId={projectId} title={paidByOther ? `Plan of ${projectName}` : "Your plan"}>
      <DailyUsageChart projectId={projectId} />
      <AiChecksBilling projectId={projectId} />
      <SettingsBlock title="Other limits">
        <SettingsRow name="Kept runs" text={kept ? `Runs you keep stay ${kept.keepDays} days past your history. Open a run and press Keep run.` : "Open a run and press Keep run."}>
          {kept ? <LimitBar used={kept.kept} limit={kept.limit} label="Kept runs used" /> : <span>–</span>}
        </SettingsRow>
        <IngestQuotaRow projectId={projectId} />
      </SettingsBlock>
      </BillingPlan>
    </div>
  );
}
