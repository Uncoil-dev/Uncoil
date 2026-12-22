"use client";

import { Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "convex/_generated/api";
import { checkoutPageHref, type BillingInterval, type PaidPlan } from "@/lib/billing-links";
import { PlanCheckoutView } from "@/components/checkout/plan-checkout-view";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { formatPrice, monthlyPrice, planById } from "@/lib/pricing-plans";
import { checkoutButtonLabel, TRIAL_DAYS } from "@/lib/checkout-trial";

function isPaidPlan(value: string | null): value is PaidPlan {
  return value === "pro" || value === "team";
}

function isBillingInterval(value: string | null): value is BillingInterval {
  return value === "monthly" || value === "annual";
}

/**
 * The step between a pricing button and Stripe. Signed out: sign up first, then come back here.
 * Signed in: Stripe opens at once; the plan goes on the account and covers all its projects.
 * The page only stays on screen while Stripe opens, after a cancel, or when checkout failed.
 */
function PricingCheckout() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const auth = useConvexAuthReadiness();
  const account = useQuery(api.billing.getMyBillingAccount, auth.isAuthenticated ? {} : "skip");
  const plan = isPaidPlan(searchParams.get("plan")) ? searchParams.get("plan") as PaidPlan : "pro";
  const interval = isBillingInterval(searchParams.get("interval")) ? searchParams.get("interval") as BillingInterval : "monthly";
  const projectId = searchParams.get("project");
  const cancelled = searchParams.get("cancelled") === "1";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);
  const returnPath = checkoutPageHref(plan, interval, projectId);

  /** Opens Stripe. Resolves to an error message when checkout could not start. */
  async function openStripe(): Promise<string> {
    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: projectId ?? undefined, plan, interval }),
      });
      const data = await response.json().catch(() => ({})) as { url?: string; error?: string };
      if (!response.ok || !data.url) return data.error ?? "Checkout is unavailable right now.";
      window.location.assign(data.url);
      return "";
    } catch {
      return "Checkout is unavailable right now.";
    }
  }

  function retry() {
    setPending(true);
    setError("");
    void openStripe().then((message) => { setError(message); if (message) setPending(false); });
  }

  const alreadyPaid = Boolean(account?.stripeSubscriptionId && account.stripeSubscriptionStatus !== "canceled");
  const start = useEffectEvent(() => {
    if (started.current || cancelled || auth.status === "loading") return;
    if (auth.status === "unauthenticated") {
      started.current = true;
      router.replace(`/sign-up?redirect_url=${encodeURIComponent(returnPath)}`);
      return;
    }
    if (!account || alreadyPaid) return;
    started.current = true;
    void openStripe().then(setError);
  });
  useEffect(() => start(), [auth.status, account, alreadyPaid, cancelled]);

  const planInfo = planById(plan);
  const price = monthlyPrice(planInfo, interval);
  const total = formatPrice(interval === "annual" ? price * 12 : price);
  const per = interval === "annual" ? "a year" : "a month";
  const trialDays = account && !account.trialAvailable ? 0 : TRIAL_DAYS;
  const busy = !cancelled && !error && !alreadyPaid;
  const late = account?.stripeSubscriptionStatus === "past_due" || account?.stripeSubscriptionStatus === "unpaid";
  const heading = late ? "Your last payment failed." : alreadyPaid ? "You already have a plan." : cancelled ? "No charge made." : error ? "Stripe didn't open." : "Opening Stripe…";

  return (
    <PlanCheckoutView
      planName={planInfo.name}
      interval={interval}
      heading={heading}
      total={total}
      per={per}
      spans={planInfo.spans}
      projects={planInfo.projects}
      message={late
        ? "You already have a plan, so there is no need to buy it again. Open Billing, update your card and pay the open invoice to get it back."
        : alreadyPaid
        ? "Your account is already on a paid plan. Change or cancel it from Billing."
        : cancelled
          ? "Nothing was charged. Open Stripe again when you're ready."
          : error
            ? error
            : `${trialDays ? `${trialDays} days free, then ${total} ${per}. ` : ""}The plan goes on your account and covers all your projects. You land on your Projects page when you're done.`}
      busy={busy}
      action={alreadyPaid
        ? { kind: "link", href: projectId ? `/dashboard/${encodeURIComponent(projectId)}/billing` : "/dashboard/projects", label: "Open billing" }
        : { kind: "button", onClick: retry, disabled: pending, label: pending ? "Opening Stripe…" : checkoutButtonLabel(total, per, trialDays) }}
    />
  );
}

export default function PricingCheckoutPage() {
  return <Suspense fallback={null}><PricingCheckout /></Suspense>;
}
