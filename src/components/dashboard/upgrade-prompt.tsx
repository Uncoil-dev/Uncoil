"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { pricingCheckoutHref, type PaidPlan } from "@/lib/billing-links";
import { trialLine } from "@/lib/checkout-trial";
import { planChangeRows } from "@/lib/plan-limits";
import { planById, type PlanId } from "@/lib/pricing-plans";

/** A calm "this is part of Pro" card, shown where a Free project reaches a paid feature. */
export function UpgradePrompt({ feature, plan = "pro", from = "free", trial = false, projectId, children, onClose }: { feature: string; plan?: PaidPlan; from?: PlanId; trial?: boolean; projectId?: string; children: ReactNode; onClose?: () => void }) {
  const target = planById(plan);
  const { canPay, known } = useProjectAccess(projectId ?? "");
  const hideUpgrade = Boolean(projectId) && !canPay;
  return (
    <div role="dialog" aria-label={`${feature} is part of ${target.name}`} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md border border-black bg-[#eceae3] p-6 text-[#090909]">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em]"><span className="bg-[#f4d44d] px-1.5 py-0.5">{target.name}</span> feature</p>
        <h2 className="mt-3 text-xl font-semibold tracking-tight">{feature} is part of {target.name}</h2>
        <p className="mt-2 text-sm leading-6 text-black/75">{children}</p>
        <dl aria-label={`${planById(from).name} to ${target.name}`} className="mt-4 divide-y divide-black/15 border border-black/15 font-mono text-[11px]">
          {planChangeRows(from, plan).map((row) => <div key={row.label} className="flex items-center justify-between px-3 py-2"><dt className="text-black/60">{row.label}</dt><dd><span className="text-black/50">{row.from}</span> <span aria-hidden>to</span> <span className="font-semibold">{row.to}</span></dd></div>)}
        </dl>
        <p className="mt-3 font-mono text-[11px] text-black/60">{target.name} is ${target.monthly} a month. {trial ? `${trialLine()}. ` : ""}Tracing, costs and the trace viewer stay free.</p>
        {hideUpgrade && known ? <RoleNote need="pay" className="mt-5" /> : null}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {hideUpgrade ? null : <Link href={pricingCheckoutHref(plan, "monthly", projectId)} className="inline-flex items-center gap-2 bg-black px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.12em] text-white hover:bg-black/85">Upgrade to {target.name} <ArrowRight className="size-3.5" /></Link>}
          {onClose ? <button type="button" onClick={onClose} className="font-mono text-[11px] uppercase tracking-[0.12em] underline underline-offset-4">Not now</button> : null}
        </div>
      </div>
    </div>
  );
}
