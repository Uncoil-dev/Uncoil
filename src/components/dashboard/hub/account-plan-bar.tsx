"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import type { FunctionReturnType } from "convex/server";
import { api } from "convex/_generated/api";
import { BillingPortalButton } from "@/components/dashboard/billing-portal-button";
import { useCountedUsage } from "@/hooks/use-counted-usage";
import { SELF_HOSTED_TIER } from "@/lib/self-hosted";
import { planById, plans, type PlanId } from "@/lib/pricing-plans";

type Usage = NonNullable<FunctionReturnType<typeof api.billing.getMyUsage>>;

/**
 * The account's plan on the Projects page: one plan and one monthly span pool shared by every project.
 * Right after checkout it opens with a line saying the plan is on. With `hideFree` it stays away for an account
 * that never paid, so the start screen of a new account does not open with limits.
 */
export function AccountPlanBar({ hideFree = false }: { hideFree?: boolean }) {
  const usage = useCountedUsage(useQuery(api.billing.getMyUsage, {}));
  const justPaid = useSearchParams().get("checkout") === "success";
  if (hideFree && usage?.planTier === "free" && !usage.hasCustomer && !usage.hasSubscription && !usage.workspaceTier && !justPaid) return null;
  return usage ? <AccountPlanBarView usage={usage} justPaid={justPaid} /> : null;
}

/** The line shown right after checkout: the plan is on, or about to be. */
export function CheckoutDone({ usage }: { usage: Usage }) {
  const plan = plans.find((item) => item.id === usage.planTier) ?? planById("team");
  const paidOn = plan.id !== "free";
  return (
    <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-[#F4D44D] px-3 py-2 font-mono text-[12px] text-[#0B0D10]">
      <strong className="font-semibold">{paidOn ? `${plan.name} is on.` : "Checkout complete."}</strong>
      <span>{paidOn ? `It covers all your projects${usage.maxProjects ? `, up to ${usage.maxProjects}` : ""}.` : "Your plan switches on in a few seconds."}</span>
    </p>
  );
}

export function AccountPlanBarView({ usage, justPaid }: { usage: Usage; justPaid: boolean }) {
  if (usage.planTier === SELF_HOSTED_TIER) {
    return (
      <section aria-label="Your plan" className="flex flex-wrap items-center gap-x-6 gap-y-2 border border-[#1F242C] bg-[#0E1115] px-3 py-2.5 font-mono text-[11px] text-[#C9CED6]">
        <span className="text-sm text-[#E6E9EE]">Self-hosted</span>
        <span>{usage.spans.toLocaleString("en-US")} spans this month, no limit</span>
        <span className="text-[#8B93A1]">{usage.projects} projects</span>
      </section>
    );
  }
  const tier = (plans.some((p) => p.id === usage.planTier) ? usage.planTier : "team") as PlanId;
  const plan = planById(tier);
  const limit = tier === "free" ? plans[0].spanLimit : plan.spanLimit;
  const share = Math.min(1, usage.spans / limit);
  // Without a project there is no billing page, so the bar opens the billing portal itself.
  const portal = !usage.billingProjectId && usage.hasCustomer;
  const upgrade = tier === "free" && !(portal && usage.hasSubscription);
  const billing = usage.billingProjectId ? `/dashboard/${usage.billingProjectId}/billing` : "/pricing";
  const leftOn = !justPaid && usage.projects === 0 && usage.hasSubscription && !usage.cancelAtPeriodEnd;
  const link = "font-mono text-[11px] text-[#F4D44D] hover:underline";

  return (
    <section aria-label="Your plan" className="border border-[#1F242C] bg-[#0E1115]">
      {justPaid ? <CheckoutDone usage={usage} /> : null}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-3 py-2.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B93A1]">Plan</span>
        <span className="font-mono text-sm text-[#E6E9EE]">{plan.name}</span>
        <span className="flex min-w-[220px] flex-1 items-center gap-3">
          <span className="h-1.5 flex-1 bg-[#161A20]" aria-hidden="true"><span className={`block h-full ${share >= 1 ? "bg-[#FF6B6B]" : "bg-[#F4D44D]"}`} style={{ width: `${share * 100}%` }} /></span>
          <span className="font-mono text-[11px] text-[#C9CED6]">{usage.spans.toLocaleString("en-US")} / {limit.toLocaleString("en-US")} spans this month, shared</span>
        </span>
        <span className="font-mono text-[11px] text-[#8B93A1]">{usage.projects}{usage.maxProjects ? ` of ${usage.maxProjects}` : ""} projects</span>
        {portal ? <BillingPortalButton label="Billing →" className={link} /> : null}
        {upgrade || !portal ? <Link href={upgrade ? "/pricing" : billing} className={link}>{upgrade ? "Upgrade" : "Billing"} →</Link> : null}
      </div>
      {usage.workspaceTier ? (
        <p className="border-t border-[#1F242C] px-3 py-2.5 text-[12px] leading-5 text-[#E6E9EE]">
          Projects in this workspace are on its owner&apos;s {planById(usage.workspaceTier as PlanId).name} plan. They don&apos;t count toward yours.
        </p>
      ) : null}
      {leftOn ? (
        <p className="border-t border-[#1F242C] px-3 py-2.5 text-[12px] leading-5 text-[#E6E9EE]">
          You have no project, but your {tier === "free" ? "paid plan" : `${plan.name} plan`} stays on and you keep being charged until you cancel it in billing.
        </p>
      ) : null}
    </section>
  );
}
