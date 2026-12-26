"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { useSearchParams } from "next/navigation";
import type { FunctionReturnType } from "convex/server";
import { api } from "convex/_generated/api";
import { SELF_HOSTED_TIER } from "@/lib/self-hosted";
import { planById, plans, type PlanId } from "@/lib/pricing-plans";

type Usage = NonNullable<FunctionReturnType<typeof api.billing.getMyUsage>>;

/**
 * The account's plan on the Projects page: one plan and one monthly span pool shared by every project.
 * Right after checkout it opens with a line saying the plan is on.
 */
export function AccountPlanBar() {
  const usage = useQuery(api.billing.getMyUsage, {});
  const justPaid = useSearchParams().get("checkout") === "success";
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
  const billing = usage.billingProjectId ? `/dashboard/${usage.billingProjectId}/billing` : "/pricing";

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
        <Link href={tier === "free" ? "/pricing" : billing} className="font-mono text-[11px] text-[#F4D44D] hover:underline">{tier === "free" ? "Upgrade" : "Billing"} →</Link>
      </div>
    </section>
  );
}
