"use client";

import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { planById, plans } from "@/lib/pricing-plans";
import { BillingPortalButton } from "./billing-portal-button";

/** What deleting the project does to the plans around it, shown before someone confirms. Empty when nothing about paying changes. */
export function DeletePlanNotice({ projectId }: { projectId: string }) {
  const notice = useQuery(api.billing.getDeleteNotice, { projectId: projectId as Id<"projects"> });
  return notice ? <DeletePlanNoticeView notice={notice} projectId={projectId} /> : null;
}

export function DeletePlanNoticeView({ notice, projectId }: { notice: NonNullable<FunctionReturnType<typeof api.billing.getDeleteNotice>>; projectId: string }) {
  const { planLeft, endsOldPlan, endsAiChecks } = notice;
  if (!planLeft && !endsOldPlan && !endsAiChecks) return null;
  // A plan that is long overdue counts as Free here while Stripe may still charge for it, so it has no name to show.
  const name = plans.find((plan) => plan.id === planLeft && plan.id !== "free")?.id;
  return (
    <div className="mt-3 max-w-xl border border-[#F4D44D]/50 px-3 py-2.5 text-[12px] leading-5 text-[#E6E9EE]">
      {planLeft ? (
        <p>
          This is your last project. Deleting it does not cancel your {name ? `${planById(name).name} plan` : "paid plan"}, so you keep being charged.
          To stop paying, cancel the plan in billing. You can also do that later from the Projects page.
        </p>
      ) : null}
      {endsOldPlan ? <p>An older plan that was bought for this project will not renew.</p> : null}
      {endsAiChecks ? <p>This project&apos;s monthly AI checks will not renew.</p> : null}
      {planLeft ? <div className="mt-1.5 flex flex-wrap items-center gap-3"><BillingPortalButton projectId={projectId} label="Open billing" className="!border-0 !bg-transparent !p-0 text-[12px] !text-[#F4D44D] underline underline-offset-4" /></div> : null}
    </div>
  );
}
