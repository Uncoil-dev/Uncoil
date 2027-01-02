"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { settingsPrimary } from "@/components/dashboard/settings/settings-ui";
import { LimitSquares } from "@/components/dashboard/settings/settings-visuals";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { pricingCheckoutHref } from "@/lib/billing-links";
import { dayBlockedLabel, dayLimitComesFirst, dayUsageLevel, dayUsageSentence, enforcedSpanLimit, hasNoSpanCap, usageLevel, usageSentence, type DayUsage, type UsageLevel } from "@/lib/plan-limits";
import { planById, type PlanId } from "@/lib/pricing-plans";
import { useDayUsage } from "@/hooks/use-day-usage";
import { useMonthlyUsage } from "@/hooks/use-monthly-usage";

const STATUS: Record<UsageLevel, string> = {
  ok: "On track",
  warn: "Getting close",
  over: "Over your plan",
  blocked: "New data paused",
};

function spanCount(n: number) {
  return `${n.toLocaleString()} ${n === 1 ? "span" : "spans"}`;
}

function resetDate(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** This month's spans as squares: the plan's included spans, then the paid plan's buffer. */
export function UsageMeter({ projectId }: { projectId: string }) {
  const { isAuthenticated } = useConvexAuthReadiness();
  const usage = useMonthlyUsage(projectId, isAuthenticated);
  const day = useDayUsage(projectId, usage?.planTier);
  const { canPay, known } = useProjectAccess(projectId);

  if (!usage || !known) return <div className="h-44 w-full animate-pulse bg-[#111418]" />;
  return <UsageMeterView refused={!canPay} usage={usage} day={day} projectId={projectId} />;
}

export function UsageMeterView({ usage, day, projectId, refused = false }: { refused?: boolean; usage: { spans: number; planTier: string; truncated?: boolean; outsideRuns?: number }; day?: DayUsage | null; projectId?: string }) {
  const tier = usage.planTier;
  const plan = planById(tier as PlanId);
  if (hasNoSpanCap(tier)) {
    return (
      <section aria-label="Monthly usage">
        <p className="text-[13px] text-[#8B93A1]">Spans this month</p>
        <p className="mt-1 font-mono text-[28px] leading-none text-[#E6E9EE]">{usage.spans.toLocaleString()}</p>
        <p className="mt-3 text-[13px] leading-5 text-[#8B93A1]">{usageSentence(usage.spans, tier, new Date())}</p>
      </section>
    );
  }

  const included = plan.spanLimit;
  const hard = enforcedSpanLimit(tier) ?? included;
  const level = usageLevel(usage.spans, tier);
  // The status names whichever limit is closest to stopping new data; the squares keep showing the month.
  const dayFirst = dayLimitComesFirst(level, day);
  const status = dayFirst ? dayUsageLevel(day) : level;
  // Once the month is used up, the day no longer decides when data returns.
  const daySentence = level === "blocked" ? null : dayUsageSentence(day, new Date());
  const next = tier === "free" ? "pro" : tier === "pro" ? "team" : null;
  const left = Math.max(0, hard - usage.spans);
  const statusText = day && dayFirst && status === "blocked" ? dayBlockedLabel(day) : STATUS[status];

  return (
    <section aria-label="Monthly usage">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] text-[#8B93A1]">Spans this month</p>
        <span className={status === "ok" ? "text-[12px] text-[#8B93A1]" : status === "warn" ? "border border-[#F4D44D]/60 px-1.5 text-[12px] text-[#E6E9EE]" : "bg-[#F4D44D] px-1.5 text-[12px] text-[#0B0D10]"}>{statusText}</span>
      </div>
      <p className="mb-4 mt-1 flex items-baseline gap-2 font-mono">
        <span className="text-[28px] leading-none text-[#E6E9EE]">{usage.spans.toLocaleString()}</span>
        <span className="text-[12.5px] text-[#8B93A1]">of {included.toLocaleString()}</span>
      </p>
      <LimitSquares used={usage.spans} limit={hard} included={included} unit="spans" />
      {status !== "ok" ? <p className="mt-3 text-[13px] leading-5 text-[#E6E9EE]">{usageSentence(usage.spans, tier, new Date())}</p> : null}
      {day && daySentence ? (
        <div className="mt-3 border-l-2 border-[#F4D44D] pl-3 text-[13px] leading-5">
          <p className="text-[#8B93A1]">Spans today: <span className="font-mono text-[#E6E9EE]">{day.used.toLocaleString()}</span> of {day.limit.toLocaleString()} a day, shared by all your projects</p>
          <p className="text-[#E6E9EE]">{daySentence}</p>
        </div>
      ) : null}
      <p className="mt-3 text-[13px] leading-5 text-[#8B93A1]">
        {level === "blocked"
          ? `New data is paused until ${resetDate()}${next ? " or you upgrade" : ""}. Everything already saved stays visible.`
          : level === "over"
            ? `You are past the included spans. Data keeps arriving for another ${spanCount(left)}, then pauses. Counts reset on ${resetDate()}.`
            : `${spanCount(left)} left ${daySentence ? "this month" : "before new data pauses"}. Counts reset on ${resetDate()}.`}
        {usage.outsideRuns && usage.outsideRuns >= usage.spans / 100 ? ` ${spanCount(usage.outsideRuns)} of these came in this month but belong to test traces, runs that began earlier or deleted data, so the daily chart leaves them out.` : ""}
        {usage.truncated ? " Very large months are counted approximately." : ""}
      </p>
      {next && status !== "ok" && refused ? <RoleNote need="pay" className="mt-3" /> : next && status !== "ok" ? (
        <Link href={pricingCheckoutHref(next, "monthly", projectId)} className={`${settingsPrimary} mt-3`}>
          Upgrade to {planById(next).name} <ArrowRight className="size-3.5" />
        </Link>
      ) : null}
    </section>
  );
}
