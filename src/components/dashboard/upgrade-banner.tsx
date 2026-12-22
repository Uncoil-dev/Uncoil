"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { pricingCheckoutHref } from "@/lib/billing-links";
import { trialLine } from "@/lib/checkout-trial";
import { usageLevel } from "@/lib/plan-limits";
import { planById, type PlanId } from "@/lib/pricing-plans";
import { useMonthlyUsage } from "@/hooks/use-monthly-usage";

/** Shows a calm heads-up near the plan's monthly span limit, and a clear upgrade prompt once it is passed. */
export function UpgradeBanner({ projectId }: { projectId: string }) {
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  const { isAuthenticated } = useConvexAuthReadiness();
  const usage = useMonthlyUsage(projectId, isAuthenticated);
  const { canPay, known } = useProjectAccess(projectId);

  if (!usage || usage.planTier === "enterprise" || pathname.endsWith("/billing") || (pathname.endsWith("/settings") && (tab === "Billing" || tab === "Usage"))) return null;
  const plan = planById(usage.planTier as PlanId);
  const level = usageLevel(usage.spans, usage.planTier);
  if (level === "ok") return null;
  const ratio = usage.spans / plan.spanLimit;

  const next = usage.planTier === "free" && usage.trialAvailable ? "pro" : usage.planTier === "pro" ? "team" : null;
  // Checkout only takes the person who pays, so the upgrade link waits until we know it is them.
  const hideUpgrade = next !== null && !canPay;
  const over = level !== "warn";
  const percent = Math.min(999, Math.round(ratio * 100));
  const message = `You've used ${percent}% of this month's ${plan.spans} spans on the ${plan.name} plan.`;

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 font-mono text-[11px] ${
        over ? "border-black bg-[#f4d44d] text-black" : "border-black/15 bg-[#fff4b5] text-black"
      }`}
    >
      <span>
        {message}{" "}
        {level === "blocked"
          ? "New data is paused until next month or an upgrade."
          : over
            ? `New data will pause soon.${hideUpgrade ? "" : " Upgrade to keep everything coming in."}`
            : hideUpgrade ? null : "Upgrade before you run out."}
        {usage.planTier === "free" && !hideUpgrade ? ` ${trialLine()}.` : ""}
      </span>
      {hideUpgrade ? (known ? <RoleNote need="pay" className="!text-[#090909]" /> : null) : <Link
        href={next ? pricingCheckoutHref(next, "monthly", projectId) : "/contact"}
        className="inline-flex items-center gap-2 bg-black px-3 py-2 uppercase tracking-[0.12em] text-white hover:bg-black/85"
      >
        {next ? `Upgrade to ${planById(next).name}` : "Talk to us"} <ArrowRight className="size-3.5" />
      </Link>}
    </div>
  );
}
