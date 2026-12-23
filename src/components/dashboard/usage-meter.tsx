"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { pricingCheckoutHref, type PaidPlan } from "@/lib/billing-links";
import { dayBlockedLabel, dayLimitComesFirst, dayUsageLevel, dayUsageSentence, enforcedSpanLimit, hasNoSpanCap, usageLevel, usageSentence, type DayUsage, type UsageLevel } from "@/lib/plan-limits";
import { planById, type PlanId } from "@/lib/pricing-plans";
import { useDayUsage } from "@/hooks/use-day-usage";
import { useUpgradePlan } from "@/hooks/use-upgrade-plan";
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

/** Monthly span meter: the bar covers the plan's included spans plus the paid buffer, with ticks at 80% and 100%. */
export function UsageMeter({ projectId }: { projectId: string }) {
  const { isAuthenticated } = useConvexAuthReadiness();
  const usage = useMonthlyUsage(projectId, isAuthenticated);
  const day = useDayUsage(projectId, usage?.planTier);
  const next = useUpgradePlan(projectId, usage?.planTier);
  const { canPay, known } = useProjectAccess(projectId);

  if (!usage || !known) return <div className="h-44 w-full animate-pulse border border-[#262C35] bg-[#0E1115]" />;
  return <UsageMeterView refused={!canPay} usage={usage} day={day} projectId={projectId} next={usage.paidByOwner ? null : next} />;
}

export function UsageMeterView({ usage, day, projectId, next, refused = false }: { refused?: boolean; usage: { spans: number; planTier: string; truncated?: boolean }; next?: PaidPlan | null; day?: DayUsage | null; projectId?: string }) {
  const tier = usage.planTier;
  const plan = planById(tier as PlanId);
  if (hasNoSpanCap(tier)) {
    return (
      <section className="border border-[#262C35] bg-[#0E1115] p-6" aria-label="Monthly usage">
        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#8B93A1]">Spans this month</div>
        <div className="mt-3 font-mono text-4xl text-[#E6E9EE]">{usage.spans.toLocaleString()}</div>
        <p className="mt-2 font-mono text-[11px] text-[#8B93A1]">{usageSentence(usage.spans, tier, new Date())}</p>
      </section>
    );
  }

  const included = plan.spanLimit;
  const hard = enforcedSpanLimit(tier) ?? included;
  const level = usageLevel(usage.spans, tier);
  // The status names whichever limit is closest to stopping new data; the monthly bar keeps showing the month.
  const dayFirst = dayLimitComesFirst(level, day);
  const status = dayFirst ? dayUsageLevel(day) : level;
  const daySentence = dayUsageSentence(day, new Date());
  const fill = Math.min(100, (usage.spans / hard) * 100);
  const includedAt = (included / hard) * 100;
  const warnAt = includedAt * 0.8;
  const left = Math.max(0, hard - usage.spans);

  return (
    <section
      className={`border bg-[#0E1115] p-6 ${status === "blocked" ? "border-[#F4D44D]" : "border-[#262C35]"}`}
      aria-label="Monthly usage"
    >
      <p className="mb-5 max-w-2xl font-mono text-[12px] leading-relaxed text-[#E6E9EE]">{usageSentence(usage.spans, tier, new Date())}</p>
      {day && daySentence ? (
        <div className="mb-6 max-w-2xl border-l-2 border-[#F4D44D] pl-4 font-mono">
          <div className="text-[10px] uppercase tracking-[0.2em] text-[#8B93A1]">Spans today</div>
          <div className="mt-2 flex items-baseline gap-3">
            <span className="text-2xl text-[#E6E9EE]">{day.used.toLocaleString()}</span>
            <span className="text-[12px] text-[#8B93A1]">of {day.limit.toLocaleString()} a day, shared by all your projects</span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-[#E6E9EE]">{daySentence}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#8B93A1]">Spans this month · {plan.name} plan</div>
          <div className="mt-3 flex items-baseline gap-3 font-mono">
            <span className="text-4xl text-[#E6E9EE]">{usage.spans.toLocaleString()}</span>
            <span className="text-[12px] text-[#8B93A1]">of {included.toLocaleString()} included</span>
          </div>
        </div>
        <span
          className={`px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.15em] ${
            status === "ok" ? "border border-black/20 text-[#E6E9EE]" : status === "warn" ? "border border-[#F4D44D]/60 text-[#E6E9EE]" : "bg-[#F4D44D] text-[#0B0D10]"
          }`}
        >
          {day && dayFirst && status === "blocked" ? dayBlockedLabel(day) : STATUS[status]}
        </span>
      </div>

      <div
        className="relative mt-6 h-4 border border-[#262C35] bg-[#0B0D10]"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={hard}
        aria-valuenow={Math.min(usage.spans, hard)}
        aria-label={`${usage.spans.toLocaleString()} spans used`}
      >
        {hard > included ? (
          <div
            className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.10)_0_2px,transparent_2px_6px)]"
            style={{ width: `${100 - includedAt}%` }}
          />
        ) : null}
        <div className={`absolute inset-y-0 left-0 ${level === "ok" ? "bg-[#E6E9EE]" : "bg-[#F4D44D]"}`} style={{ width: `${fill}%` }} />
        <div className="absolute -inset-y-1 w-px bg-[#6B7380]" style={{ left: `${warnAt}%` }} />
        <div className="absolute -inset-y-1.5 w-px bg-[#E6E9EE]" style={{ left: `${includedAt}%` }} />
      </div>
      <div className="relative mt-2 h-4 font-mono text-[9px] uppercase tracking-widest text-[#8B93A1]">
        <span className="absolute -translate-x-1/2 max-sm:hidden" style={{ left: `${warnAt}%` }}>80%</span>
        <span className="absolute -translate-x-full whitespace-nowrap pr-1" style={{ left: `${includedAt}%` }}>{plan.spans} included</span>
      </div>
      {hard > included ? <div className="mt-1 text-right font-mono text-[9px] uppercase tracking-widest text-[#8B93A1]">Hatched = buffer · new data stops at {hard.toLocaleString()}</div> : null}

      <p className="mt-4 max-w-2xl font-mono text-[11px] leading-relaxed text-[#8B93A1]">
        {level === "blocked"
          ? `New data is paused until ${resetDate()}${next ? " or you upgrade" : ""}. Everything already saved stays visible.`
          : level === "over"
            ? `You are past the included spans. Data keeps arriving for another ${spanCount(left)}, then pauses. Counts reset on ${resetDate()}.`
            : `${spanCount(left)} left ${daySentence ? "this month" : "before new data pauses"}. Counts reset on ${resetDate()}.`}
        {usage.truncated ? " Very large months are counted approximately." : ""}
      </p>
      {next && status !== "ok" && refused ? <RoleNote need="pay" className="mt-4" /> : next && status !== "ok" ? (
        <Link
          href={pricingCheckoutHref(next, "monthly", projectId)}
          className="mt-4 inline-flex items-center gap-2 bg-[#F4D44D] px-3 py-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#0B0D10] hover:bg-[#fff4b5]"
        >
          Upgrade to {planById(next).name} <ArrowRight className="size-3.5" />
        </Link>
      ) : null}
    </section>
  );
}
