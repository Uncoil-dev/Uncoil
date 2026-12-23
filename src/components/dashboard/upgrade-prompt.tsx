"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";

import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { adminButtonPrimary } from "@/components/dashboard/project-admin-shell";
import { useUpgradePlan } from "@/hooks/use-upgrade-plan";
import { pricingCheckoutHref } from "@/lib/billing-links";
import { trialLine } from "@/lib/checkout-trial";
import { planChangeRows } from "@/lib/plan-limits";
import { planById } from "@/lib/pricing-plans";

/**
 * A calm "this is part of Pro" card, shown where a Free project reaches a paid feature. It is dark like the rest of the dashboard.
 * Colors are hex values because the dashboard shell repaints every black or cream utility class inside it.
 */
export function UpgradePrompt({ feature, trial = false, projectId, children, onClose }: { feature: string; trial?: boolean; projectId?: string; children: ReactNode; onClose?: () => void }) {
  const plan = useUpgradePlan(projectId, "free");
  const { canPay, known } = useProjectAccess(projectId ?? "");
  if (!plan) return null;
  const target = planById(plan);
  const hideUpgrade = Boolean(projectId) && !canPay;
  return (
    <div role="dialog" aria-label={`${feature} is part of ${target.name}`} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md border border-[#292929] bg-[#101010] p-6 text-[#dedede]">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em]"><span className="bg-[#f4d44d] px-1.5 py-0.5 text-[#090909]">{target.name}</span> feature</p>
        <h2 className="mt-3 text-xl font-semibold tracking-tight">{feature} is part of {target.name}</h2>
        <p className="mt-2 text-sm leading-6">{children}{plan === "team" ? " A teammate made this project, and Pro only covers projects you make yourself. Team covers the whole workspace." : ""}</p>
        <dl aria-label={`Free to ${target.name}`} className="mt-4 divide-y divide-[#292929] border border-[#292929] font-mono text-[11px]">
          {planChangeRows("free", plan).map((row) => <div key={row.label} className="flex items-center justify-between px-3 py-2"><dt>{row.label}</dt><dd><span className="text-[#8b8b8b]">{row.from}</span> <span aria-hidden>to</span> <span className="font-semibold">{row.to}</span></dd></div>)}
        </dl>
        <p className="mt-3 font-mono text-[11px]">{target.name} is ${target.monthly} a month. {trial ? `${trialLine()}. ` : ""}Tracing, costs and the trace viewer stay free.</p>
        {hideUpgrade && known ? <RoleNote need="pay" className="mt-5" /> : null}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {hideUpgrade ? null : <Link href={pricingCheckoutHref(plan, "monthly", projectId)} className={adminButtonPrimary}>Upgrade to {target.name} <ArrowRight className="size-3.5" /></Link>}
          {onClose ? <button type="button" onClick={onClose} className="font-mono text-[11px] uppercase tracking-[0.12em] underline underline-offset-4">Not now</button> : null}
        </div>
      </div>
    </div>
  );
}
