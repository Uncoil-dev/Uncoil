"use client";

import { settingsPageFor } from "@/lib/settings-pages";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";

import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { pricingCheckoutHref } from "@/lib/billing-links";
import { trialLine } from "@/lib/checkout-trial";
import { dayLimitComesFirst, dayUsageLevel, dayUsageSentence, hasNoSpanCap, usageLevel } from "@/lib/plan-limits";
import { planById, type PlanId } from "@/lib/pricing-plans";
import { useLatePayment } from "@/components/dashboard/late-payment-notice";
import { useDayUsage } from "@/hooks/use-day-usage";
import { useMonthlyUsage, type MonthlyUsage } from "@/hooks/use-monthly-usage";

type HeldHistory = NonNullable<NonNullable<MonthlyUsage>["heldHistory"]>;

/** After a plan drops: which runs go, when, and how to keep them. Billing itself needs no link to billing. */
export function HeldHistoryLine({ held, billingHref }: { held: HeldHistory; billingHref: string | null }) {
  // The history is kept to the end of that UTC day.
  const day = new Date(held.until - 1).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F4D44D] bg-[#fff4b5] px-5 py-3 font-mono text-[11px] text-[#0B0D10]">
      <span>
        This project&apos;s plan now shows {held.days} days of history. Older runs will be deleted after {day}. Go back to {held.planTier === "enterprise" ? "Enterprise" : "a paid plan"} by then to keep them.
      </span>
      {billingHref ? <Link href={billingHref} className="inline-flex items-center gap-2 bg-[#0B0D10] px-3 py-2 uppercase tracking-[0.12em] text-[#E6E9EE] hover:bg-[#262C35]">See plans <ArrowRight className="size-3.5" /></Link> : null}
    </div>
  );
}

/** The project's plan notices: history that is about to be deleted, and the monthly span limit. */
export function UpgradeBanner({ projectId }: { projectId: string }) {
  const { isAuthenticated } = useConvexAuthReadiness();
  const usage = useMonthlyUsage(projectId, isAuthenticated);
  const pathname = usePathname();
  const tab = useSearchParams().get("tab");
  if (!usage) return null;
  const onBilling = pathname.endsWith("/billing") || (pathname.endsWith("/settings") && settingsPageFor(tab) === "billing");
  return (
    <>
      {usage.heldHistory ? <HeldHistoryLine held={usage.heldHistory} billingHref={onBilling ? null : `/dashboard/${projectId}/billing`} /> : null}
      {onBilling ? null : <SpanLimitBanner projectId={projectId} usage={usage} />}
    </>
  );
}

/** Shows a calm heads-up near the plan's monthly span limit or the Free daily one, and a clear upgrade prompt once it is passed. */
function SpanLimitBanner({ projectId, usage }: { projectId: string; usage: NonNullable<MonthlyUsage> }) {
  const day = useDayUsage(projectId, usage.planTier);
  const { canPay, known } = useProjectAccess(projectId);
  const late = useLatePayment();

  // Someone with an open payment already has a plan, so an upgrade would be refused. The payment notice says what to do.
  if (late || hasNoSpanCap(usage.planTier)) return null;
  const plan = planById(usage.planTier as PlanId);
  const monthLevel = usageLevel(usage.spans, usage.planTier);
  const daySentence = dayLimitComesFirst(monthLevel, day) ? dayUsageSentence(day, new Date()) : null;
  const level = daySentence ? dayUsageLevel(day) : monthLevel;
  if (level === "ok") return null;
  const ratio = usage.spans / plan.spanLimit;

  const next = usage.planTier === "free" ? "pro" : usage.planTier === "pro" ? "team" : null;
  // Checkout only takes the person who pays, so the upgrade link waits until we know it is them.
  const hideUpgrade = next !== null && !canPay;
  // A Free account that used its trial may still hold an unpaid subscription, which checkout refuses. Billing handles both.
  const href = !next ? "/contact" : usage.planTier === "free" && !usage.trialAvailable ? `/dashboard/${projectId}/billing` : pricingCheckoutHref(next, "monthly", projectId);
  const over = level !== "warn";
  const percent = Math.min(999, Math.round(ratio * 100));
  const message = `You've used ${percent}% of this month's ${plan.spans} spans on the ${plan.name} plan.`;

  // Hex text color: the dashboard shell turns the text-black class pale, which is unreadable on yellow.
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 font-mono text-[11px] ${
        over ? "border-black bg-[#f4d44d] text-[#090909]" : "border-black/15 bg-[#fff4b5] text-[#090909]"
      }`}
    >
      <span>
        {daySentence ?? message}{" "}
        {daySentence
          ? null
          : level === "blocked"
          ? "New data is paused until next month or an upgrade."
          : over
            ? `New data will pause soon.${hideUpgrade ? "" : " Upgrade to keep everything coming in."}`
            : hideUpgrade ? null : "Upgrade before you run out."}
        {usage.planTier === "free" && usage.trialAvailable && !hideUpgrade ? ` ${trialLine()}.` : ""}
      </span>
      {hideUpgrade ? (known ? <RoleNote need="pay" className="!text-[#090909]" /> : null) : <Link
        href={href}
        className="inline-flex items-center gap-2 bg-black px-3 py-2 uppercase tracking-[0.12em] text-white hover:bg-black/85"
      >
        {next ? `Upgrade to ${planById(next).name}` : "Talk to us"} <ArrowRight className="size-3.5" />
      </Link>}
    </div>
  );
}
