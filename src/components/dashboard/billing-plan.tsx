"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "convex/react";
import { Check, BarChart3, Users, Shield, type LucideIcon } from "lucide-react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { Panel, StatTile, adminButton, adminButtonPrimary } from "@/components/dashboard/project-admin-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, formatCurrency } from "@/lib/utils";
import type { BillingInterval } from "@/lib/billing-links";
import { SELF_HOSTED_TIER } from "@/lib/self-hosted";
import { formatPrice, monthlyPrice, planById, plans, projectsLabel, type PlanId } from "@/lib/pricing-plans";
import { keptRunsLine } from "@/lib/retention";
import { TRIAL_DAYS } from "@/lib/checkout-trial";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { BillingPortalButton, openBillingPortal } from "./billing-portal-button";
import { ChangePlanDialog, type PickablePlan } from "./change-plan-dialog";
import { useMonthlyUsage } from "@/hooks/use-monthly-usage";

type PlanCardData = {
  id: PlanId | "enterprise";
  name: string;
  price: string;
  note?: string;
  audience: string;
  popular: boolean;
  icon?: LucideIcon;
  features: readonly string[];
};

const PLAN_ICONS: Partial<Record<PlanId, LucideIcon>> = { pro: BarChart3, team: Users };

const ENTERPRISE_CARD: PlanCardData = {
  id: "enterprise",
  name: "Enterprise",
  price: "Custom",
  audience: "Compliance, retention, deployment needs",
  popular: false,
  icon: Shield,
  features: ["Unlimited spans", "Custom retention", "Self-hosting help", "Rollout support"],
};

/** Builds the Free, Pro and Team cards from the shared plan list, followed by Enterprise. */
export function buildPlanCards(interval: BillingInterval): PlanCardData[] {
  const shared = plans.map((plan): PlanCardData => ({
    id: plan.id,
    name: plan.name,
    price: formatPrice(monthlyPrice(plan, interval)),
    note: plan.monthly > 0 ? "/mo" : undefined,
    audience: plan.line,
    popular: plan.id === "pro",
    icon: PLAN_ICONS[plan.id],
    features: [
      `${plan.spans.toUpperCase()} spans / month`,
      `${plan.retention.replace(" days", "-day")} retention`,
      keptRunsLine(plan.id),
      projectsLabel(plan),
      `${plan.members} team ${plan.members === "1" ? "member" : "members"}`,
      ...(plan.id === "team" ? ["Everything in Pro, plus"] : []),
      ...plan.features,
    ],
  }));
  return [...shared, ENTERPRISE_CARD];
}

/** "Trial ends Dec 19", "Cancelled, Pro until Dec 19" or "Payment failed", so each is visible at a glance. */
export function subscriptionLine(planName: string, account: { stripeSubscriptionStatus: string | null; cancelAtPeriodEnd: boolean; subscriptionCurrentPeriodEnd: number | null } | null | undefined) {
  if (account?.stripeSubscriptionStatus === "past_due" || account?.stripeSubscriptionStatus === "unpaid") return "Payment failed";
  if (!account?.subscriptionCurrentPeriodEnd || account.stripeSubscriptionStatus === "canceled") return null;
  const day = new Date(account.subscriptionCurrentPeriodEnd).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (account.cancelAtPeriodEnd) return `Cancelled, ${planName} until ${day}`;
  if (account.stripeSubscriptionStatus === "trialing") return `Trial ends ${day}`;
  return null;
}

export function BillingPlan({ projectId }: { projectId: string }) {
  const [annual, setAnnual] = useState(false);
  const [dialogPlan, setDialogPlan] = useState<PickablePlan | null>(null);
  const summary = useQuery(api.projects.getProjectManagementSummary, projectId ? {
    projectId: projectId as Id<"projects">,
  } : "skip");

  const usage = useMonthlyUsage(projectId);
  const { canPay, known } = useProjectAccess(projectId);

  // The plan and its Stripe customer belong to the signed-in person's account, not to this project.
  const account = useQuery(api.billing.getMyPlan, {});

  const kept = useQuery(api.keptRuns.keptRunUsage, projectId ? { projectId: projectId as Id<"projects"> } : "skip");

  if (summary === undefined) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28 w-full rounded-none bg-[#111418]" />
        <Skeleton className="h-80 w-full rounded-none bg-[#111418]" />
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="border border-[#262C35] bg-[#0E1115] p-6 font-mono text-sm text-[#8B93A1]">
        Project not found or access denied.
      </div>
    );
  }

  const currentPlan = summary.project.planTier ?? "free";
  if (currentPlan === SELF_HOSTED_TIER) {
    return (
      <Panel title="Self-hosted" hint="This copy of Uncoil runs on your own servers, so there is no plan to buy.">
        <p className="text-sm leading-6 text-[#E6E9EE]">No limit on spans, projects or members. Alerts, the kill switch and Ask AI for any question are on. AI features use the model keys you set. Company sign-in (SAML) is not included.</p>
      </Panel>
    );
  }
  const planName = currentPlan === "enterprise" ? "Enterprise" : planById(currentPlan).name;
  // On a workspace owner's plan there is nothing for anyone else to buy or change here.
  const payer = summary.project.workspacePlanOwnerId;
  const paidByOwner = payer !== null && account !== undefined && payer !== account?.ownerId;
  // Pro covers only what its payer made, so it is no use on a teammate's project.
  const byTeammate = account !== undefined && summary.project.ownerId !== null && summary.project.ownerId !== account?.ownerId;
  const status = paidByOwner ? "Paid by the workspace owner" : subscriptionLine(planName, account);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Current plan"
          value={currentPlan.toUpperCase()}
          detail={(status ? `${status}. ` : "") + (usage && currentPlan !== "enterprise" ? `${usage.spans.toLocaleString()} of ${planById(currentPlan).spans} spans this month, shared by ${usage.projects} project${usage.projects === 1 ? "" : "s"}` : "From project metadata")}
        />
        <StatTile label="Saved spend" value={formatCurrency(summary.totals.totalCostUsd)} detail={`${summary.totals.totalRuns.toLocaleString()} saved runs`} />
        <StatTile label="Saved spans" value={summary.totals.totalSpans.toLocaleString()} detail={`${summary.totals.failedRuns.toLocaleString()} ${summary.totals.failedRuns === 1 ? "run" : "runs"} failed or died midway`} />
        <StatTile
          label="Kept runs"
          value={kept ? `${kept.kept.toLocaleString()} / ${kept.limit.toLocaleString()}` : "-"}
          detail={kept ? `Each kept ${kept.keepDays} days past your history` : "Open a run and press Keep run"}
        />
      </div>

      <Panel
        title="Plans"
        hint={paidByOwner
          ? `This project is on the workspace owner's ${planName} plan and uses its spans, so you don't need a plan for it. Only that owner can change the plan.`
          : "One plan covers every project you create, and they share its spans. Team also covers the projects teammates make in workspaces you created. Paid plans use Stripe Checkout; change plan, card and invoices in the billing portal."}
        action={
          <div className="flex items-center gap-2">
            {paidByOwner || !canPay ? null : <button type="button" onClick={() => setDialogPlan(currentPlan === "free" && !byTeammate ? "pro" : currentPlan === "enterprise" ? currentPlan : "team")} className={adminButtonPrimary}>Change plan</button>}
            {account?.hasCustomer ? <BillingPortalButton projectId={projectId} className={adminButton} /> : null}
            <div className="flex border border-[#262C35] p-0.5" aria-label="Billing interval">
              <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)} className={cn("px-3 py-1.5 font-mono text-[10px] uppercase text-[#8B93A1]", !annual && "bg-[#E6E9EE] text-[#0B0D10]")}>Monthly</button>
              <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)} className={cn("px-3 py-1.5 font-mono text-[10px] uppercase text-[#8B93A1]", annual && "bg-[#E6E9EE] text-[#0B0D10]")}>Annual −20%</button>
            </div>
          </div>
        }
      >
        {known && !canPay && !paidByOwner ? <RoleNote need="pay" className="mb-4" /> : null}
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
          {buildPlanCards(annual ? "annual" : "monthly").map((plan) => (
            <PlanCard
              key={plan.id}
              plan={plan}
              current={plan.id === currentPlan}
              interval={annual ? "annual" : "monthly"}
              canPay={canPay}
              hasSubscription={account?.hasSubscription ?? false}
              paidByOwner={paidByOwner}
              byTeammate={byTeammate}
              onChoose={() => setDialogPlan(plan.id)}
            />
          ))}
        </div>
      </Panel>
      {dialogPlan ? (
        <ChangePlanDialog
          key={dialogPlan}
          open
          onOpenChange={(open) => { if (!open) setDialogPlan(null); }}
          current={currentPlan}
          initial={dialogPlan}
          initialInterval={annual ? "annual" : "monthly"}
          projectId={projectId}
          usedSpans={usage?.spans}
          trialDays={account && !account.trialAvailable ? 0 : TRIAL_DAYS}
          hasSubscription={account?.hasSubscription ?? false}
          byTeammate={byTeammate}
          onPortal={() => void openBillingPortal(projectId)}
        />
      ) : null}
    </div>
  );
}

export function PlanCard({
  plan,
  current,
  interval,
  canPay,
  hasSubscription,
  paidByOwner,
  byTeammate,
  onChoose,
}: {
  plan: PlanCardData;
  current: boolean;
  interval: "monthly" | "annual";
  canPay: boolean;
  hasSubscription: boolean;
  paidByOwner: boolean;
  byTeammate: boolean;
  onChoose: () => void;
}) {
  const Icon = plan.icon;
  const footer = "mt-6 border border-[#262C35] px-3 py-2 text-center font-mono text-[10px] uppercase text-[#8B93A1]";

  return (
    <div className={cn("relative flex h-full flex-col border p-5", current ? "border-[#F4D44D] bg-[#111418]" : "border-[#262C35] bg-[#0B0D10]")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          {Icon && (
            <div className="flex size-8 items-center justify-center border border-[#262C35]">
              <Icon className="size-4 text-[#E6E9EE]" />
            </div>
          )}
          <div>
            <h4 className="font-mono text-base uppercase text-[#E6E9EE]">{plan.name}</h4>
            <p className="mt-0.5 text-[12px] text-[#8B93A1]">{plan.audience}</p>
          </div>
        </div>
        {current ? (
          <span className="bg-[#F4D44D] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[#0B0D10]">Current</span>
        ) : plan.popular ? (
          <span className="border border-[#262C35] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#8B93A1]">Popular</span>
        ) : null}
      </div>
      <div className="mt-5 flex items-baseline gap-1.5">
        <span className="font-mono text-2xl text-[#E6E9EE]">{plan.price}</span>
        {plan.note && <span className="font-mono text-[10px] text-[#8B93A1]">{plan.note}</span>}
        {interval === "annual" && (plan.id === "pro" || plan.id === "team") ? <span className="font-mono text-[9px] text-[#6B7380]">billed annually</span> : null}
      </div>
      <ul className="mt-5 flex-1 space-y-2.5">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-center gap-3 text-[12px] text-[#E6E9EE]">
            <Check className="size-3 shrink-0 text-[#5BE3A0]" />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      {current ? (
        <div className={footer}>Active plan</div>
      ) : paidByOwner && (plan.id === "pro" || plan.id === "team") ? (
        <div className={footer}>Ask the workspace owner</div>
      ) : byTeammate && plan.id === "pro" ? (
        <div className={footer}>Covers only projects you created</div>
      ) : !canPay && plan.id !== "enterprise" ? null : hasSubscription && (plan.id === "pro" || plan.id === "team") ? (
        <div className={footer}>Change in billing portal</div>
      ) : plan.id === "pro" || plan.id === "team" ? (
        <button type="button" onClick={onChoose} className={`${adminButtonPrimary} mt-6`}>Choose {plan.name}</button>
      ) : (
        <Link href={plan.id === "enterprise" ? "/contact" : "/dashboard"} className={`${footer} block transition-colors hover:border-[#F4D44D] hover:text-[#E6E9EE]`}>
          {plan.id === "enterprise" ? "Contact us" : "Free plan"}
        </Link>
      )}
    </div>
  );
}

export async function requestCheckoutUrl(projectId: string, plan: "pro" | "team", interval: "monthly" | "annual") {
  const response = await fetch("/api/stripe/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, plan, interval }) });
  const data = await response.json() as { url?: string; error?: string };
  if (!response.ok || !data.url) throw new Error(data.error ?? "Checkout unavailable");
  return data.url;
}

export function CheckoutButton({ projectId, plan, interval }: { projectId: string; plan: "pro" | "team"; interval: "monthly" | "annual" }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startCheckout = async () => {
    if (!projectId) return;
    setPending(true);
    setError(null);
    try {
      window.location.assign(await requestCheckoutUrl(projectId, plan, interval));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout unavailable");
      setPending(false);
    }
  };
  return (
    <>
      <button type="button" onClick={startCheckout} disabled={pending} className={`${adminButtonPrimary} mt-6`}>{pending ? "Opening checkout…" : `Choose ${planById(plan).name}`}</button>
      {error ? <p role="alert" className="mt-2 font-mono text-[11px] text-[#8B93A1]">{error}</p> : null}
    </>
  );
}
