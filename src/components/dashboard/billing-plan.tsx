"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { Check, BarChart3, Users, Shield, type LucideIcon } from "lucide-react";

import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { adminButtonPrimary } from "@/components/dashboard/project-admin-shell";
import { SettingsBlock, SettingsLoading, SettingsRow, settingsButton, settingsPrimary } from "@/components/dashboard/settings/settings-ui";
import { UsageMeter } from "@/components/dashboard/usage-meter";
import { cn } from "@/lib/utils";
import type { BillingInterval } from "@/lib/billing-links";
import { SELF_HOSTED_TIER } from "@/lib/self-hosted";
import { formatPrice, monthlyPrice, planById, plans, projectsLabel, type PlanId } from "@/lib/pricing-plans";
import { keptRunsLine } from "@/lib/retention";
import { TRIAL_DAYS } from "@/lib/checkout-trial";
import { RoleNote, useProjectAccess } from "@/components/dashboard/project-access";
import { openBillingPortal } from "./billing-portal";
import { BillingPortalButton } from "./billing-portal-button";
import { ChangePlanDialog, type PickablePlan } from "./change-plan-dialog";
import { useRefreshedQuery } from "@/hooks/use-refreshed-query";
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

/**
 * "Trial ends Dec 19, 2026", "Cancelled, Pro until Dec 19, 2026", "Renews Dec 19, 2026" or "Payment failed", so each is
 * visible at a glance. No price: yearly plans and discounts cost less than the list price, and the invoice has the amount.
 */
export function subscriptionLine(planName: string, account: { stripeSubscriptionStatus: string | null; cancelAtPeriodEnd: boolean; subscriptionCurrentPeriodEnd: number | null; hasSubscription?: boolean } | null | undefined) {
  if (account?.stripeSubscriptionStatus === "past_due" || account?.stripeSubscriptionStatus === "unpaid") return "Payment failed";
  if (!account?.subscriptionCurrentPeriodEnd || account.stripeSubscriptionStatus === "canceled") return null;
  const day = new Date(account.subscriptionCurrentPeriodEnd).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (account.cancelAtPeriodEnd) return `Cancelled, ${planName} until ${day}`;
  if (account.stripeSubscriptionStatus === "trialing") return `Trial ends ${day}`;
  return account.stripeSubscriptionStatus === "active" ? `Renews ${day}` : null;
}

/** The line under the plan's name. Someone who doesn't pay for this plan gets no payment line, since only their own account is known here. */
export function planLine(plan: PickablePlan, account: Parameters<typeof subscriptionLine>[1], canPay: boolean) {
  const own = canPay ? subscriptionLine(plan === "enterprise" ? "Enterprise" : planById(plan).name, account) : null;
  if (own) return own;
  if (plan === "free") return "$0, no card needed";
  if (plan === "enterprise") return "Custom terms";
  return canPay && account?.hasSubscription === false ? "Nothing to pay" : null;
}

/** The plan, what it costs and how much of it is used, then `children`, then on Free the plans to pick from. */
export function BillingPlan({ projectId, title = "Your plan", children }: { projectId: string; title?: string; children?: ReactNode }) {
  const [annual, setAnnual] = useState(false);
  const [dialogPlan, setDialogPlan] = useState<PickablePlan | null>(null);
  // The plan and its Stripe customer belong to the signed-in person's account, not to this project.
  const account = useQuery(api.billing.getMyPlan, {});

  // A changed plan reloads the summary at once.
  const { data: summary } = useRefreshedQuery(api.projects.getProjectManagementSummary, projectId ? {
    projectId: projectId as Id<"projects">,
  } : "skip", [projectId], account);

  const usage = useMonthlyUsage(projectId);
  const { canAdmin, canPay, known } = useProjectAccess(projectId);

  if (summary === undefined) return <><SettingsLoading />{children}</>;
  if (!summary) return <SettingsBlock title={title}><SettingsRow name="Project not found or access denied." /></SettingsBlock>;

  const currentPlan = summary.project.planTier ?? "free";
  if (currentPlan === SELF_HOSTED_TIER) {
    return (
      <>
      <SettingsBlock title="Self-hosted" text="This copy of Uncoil runs on your own servers, so there is no plan to buy.">
        <p className="p-4 text-[13px] leading-5 text-[#E6E9EE]">No limit on spans, projects or members. Alerts, the kill switch and Ask AI for any question are on. AI features use the model keys you set. Company sign-in (SAML) is not included.</p>
      </SettingsBlock>
      {children}
      </>
    );
  }
  const planName = currentPlan === "enterprise" ? "Enterprise" : planById(currentPlan).name;
  // On a workspace owner's plan there is nothing for anyone else to buy or change here.
  const payer = summary.project.workspacePlanOwnerId;
  const paidByOwner = payer !== null && account !== undefined && payer !== account?.ownerId;
  const status = paidByOwner ? "Paid by the workspace owner" : planLine(currentPlan, account, canPay);

  const listed = currentPlan === "enterprise" ? null : planById(currentPlan);
  const facts = listed ? [
    ["History", listed.retention],
    ["Projects", usage ? `${usage.projects} of ${listed.projects}` : listed.projects],
    ["People", listed.members],
  ] : [];

  return (
    <>
      <SettingsBlock title={title}>
        <div className="grid divide-[#1F242C] min-[701px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[701px]:divide-x max-[700px]:divide-y">
          <div className="flex flex-col p-4">
            <p className="text-[28px] font-semibold leading-none text-[#E6E9EE]">{planName}</p>
            {status ? <p className="mt-2 text-[13px] text-[#8B93A1]">{status}</p> : null}
            {facts.length ? (
              <dl className="mt-5 grid gap-2 text-[13px]">
                {facts.map(([name, value]) => <div key={name} className="flex justify-between gap-3"><dt className="text-[#8B93A1]">{name}</dt><dd className="font-mono text-[12.5px] text-[#E6E9EE]">{value}</dd></div>)}
              </dl>
            ) : null}
            <p className="mt-5 text-[13px] leading-5 text-[#8B93A1]">
              {paidByOwner
                ? `This project is on the workspace owner's ${planName} plan and uses its spans, so you don't need a plan for it. Only that owner can change the plan.`
                : "One plan covers every project you create, and they share its spans."}
            </p>
            {known && !canPay && !paidByOwner ? <RoleNote need="pay" className="mt-4" /> : null}
            {canPay || (canAdmin && account?.hasCustomer) ? (
              <div className="mt-auto flex flex-wrap gap-2 pt-5">
                {canPay ? <button type="button" onClick={() => setDialogPlan(currentPlan === "free" ? "pro" : currentPlan === "pro" ? "team" : currentPlan)} className={settingsPrimary}>Change plan</button> : null}
                {canAdmin && account?.hasCustomer ? <BillingPortalButton projectId={projectId} label="Card and invoices" className={settingsButton} /> : null}
              </div>
            ) : null}
          </div>
          <div className="p-4"><UsageMeter projectId={projectId} /></div>
        </div>
      </SettingsBlock>
      {children}
      {currentPlan === "free" && canPay ? (
        <SettingsBlock
          title="Plans"
          text="Team also covers the projects teammates make in workspaces you created."
          action={
            <div role="group" className="flex border border-[#262C35] p-0.5" aria-label="Billing interval">
              <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)} className={cn("h-7 px-3 text-[12px] text-[#8B93A1]", !annual && "bg-[#E6E9EE] text-[#0B0D10]")}>Monthly</button>
              <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)} className={cn("h-7 px-3 text-[12px] text-[#8B93A1]", annual && "bg-[#E6E9EE] text-[#0B0D10]")}>Annual −20%</button>
            </div>
          }
        >
          <div className="grid gap-px bg-[#262C35] sm:grid-cols-2">
            {buildPlanCards(annual ? "annual" : "monthly").map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                current={plan.id === currentPlan}
                interval={annual ? "annual" : "monthly"}
                canPay={canPay}
                hasSubscription={account?.hasSubscription ?? false}
                onChoose={() => setDialogPlan(plan.id)}
              />
            ))}
          </div>
        </SettingsBlock>
      ) : null}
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
          onPortal={() => void openBillingPortal(projectId)}
        />
      ) : null}
    </>
  );
}

function PlanCard({
  plan,
  current,
  interval,
  canPay,
  hasSubscription,
  onChoose,
}: {
  plan: PlanCardData;
  current: boolean;
  interval: "monthly" | "annual";
  canPay: boolean;
  hasSubscription: boolean;
  onChoose: () => void;
}) {
  const Icon = plan.icon;
  const footer = "mt-5 flex h-8 items-center justify-center border border-[#262C35] text-[12.5px] !text-[#8B93A1]";

  return (
    <div className="flex h-full flex-col bg-[#0E1115] p-4">
      <div className="flex items-center gap-2">
        {Icon ? <Icon className="size-4 text-[#8B93A1]" aria-hidden /> : null}
        <h3 className="text-[13px] font-semibold text-[#E6E9EE]">{plan.name}</h3>
        {current ? <span className="bg-[#E6E9EE] px-1.5 text-[11px] text-[#0B0D10]">Current</span> : plan.popular ? <span className="border border-[#262C35] px-1.5 text-[11px] text-[#8B93A1]">Popular</span> : null}
      </div>
      <p className="mt-0.5 text-[12px] text-[#8B93A1]">{plan.audience}</p>
      <p className="mt-3 flex items-baseline gap-1.5">
        <span className="font-mono text-[22px] leading-none text-[#E6E9EE]">{plan.price}</span>
        {plan.note ? <span className="text-[12px] text-[#8B93A1]">{plan.note}</span> : null}
        {interval === "annual" && (plan.id === "pro" || plan.id === "team") ? <span className="text-[12px] text-[#8B93A1]">billed annually</span> : null}
      </p>
      <ul className="mt-4 flex-1 space-y-1.5">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-[12px] leading-5 text-[#C9CED6]">
            <Check className="mt-1 size-3 shrink-0 text-[#5BE3A0]" aria-hidden />
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      {current ? (
        <div className={footer}>Your plan now</div>
      ) : !canPay && plan.id !== "enterprise" ? null : hasSubscription && (plan.id === "pro" || plan.id === "team") ? (
        <div className={footer}>Change in card and invoices</div>
      ) : plan.id === "pro" || plan.id === "team" ? (
        <button type="button" onClick={onChoose} className={cn(plan.popular ? settingsPrimary : settingsButton, "mt-5")}>Choose {plan.name}</button>
      ) : (
        <Link href={plan.id === "enterprise" ? "/contact" : "/dashboard"} className={cn(footer, "transition-colors hover:border-[#6B7380] hover:!text-[#E6E9EE]")}>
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
