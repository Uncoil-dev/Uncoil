"use client";

import Link from "next/link";
import { Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { api } from "convex/_generated/api";
import { checkoutPageHref, type BillingInterval, type PaidPlan } from "@/lib/billing-links";
import { CheckoutShell } from "@/components/checkout/checkout-shell";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { formatPrice, monthlyPrice, planById } from "@/lib/pricing-plans";
import { checkoutButtonLabel, TRIAL_DAYS } from "@/lib/checkout-trial";
import { H3, LABEL, primary, secondary } from "@/components/marketing/home/ui";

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
  const heading = alreadyPaid ? "You already have a plan." : cancelled ? "No charge made." : error ? "Stripe didn't open." : "Opening Stripe…";

  return (
    <CheckoutShell>
      <p className={`${LABEL} text-black/60`}>Uncoil {planInfo.name} · {interval}</p>
      <h1 className={`${H3} mt-5`} aria-live="polite">{heading}</h1>

      <dl className="mt-8 grid grid-cols-3 border-2 border-black bg-[#eceae3] shadow-[5px_5px_0_0_#090909] [&>div]:p-4 [&>div:not(:last-child)]:border-r-2 [&>div]:border-black">
        <Fact label="Price" value={total} sub={per} />
        <Fact label="Spans" value={planInfo.spans} sub="a month, shared" />
        <Fact label="Covers" value={planInfo.projects} sub="projects" />
      </dl>

      <p className="mt-6 text-sm leading-6 text-black/70">
        {alreadyPaid
          ? "Your account is already on a paid plan. Change or cancel it from Billing."
          : cancelled
            ? "Nothing was charged. Open Stripe again when you're ready."
            : error
              ? error
              : `${trialDays ? `${trialDays} days free, then ${total} ${per}. ` : ""}The plan goes on your account and covers all your projects. You land on your Projects page when you're done.`}
      </p>

      {busy ? (
        <div className="mt-8 h-1.5 w-full overflow-hidden bg-black/10" role="progressbar" aria-label="Opening Stripe">
          <div className="h-full w-1/3 bg-black motion-safe:animate-pulse" />
        </div>
      ) : (
        <div className="mt-8 flex flex-wrap gap-4">
          {alreadyPaid ? (
            <Link href={projectId ? `/dashboard/${encodeURIComponent(projectId)}/billing` : "/dashboard/projects"} className={primary("cream")}>Open billing <ArrowRight className="size-4" aria-hidden="true" /></Link>
          ) : (
            <button type="button" onClick={retry} disabled={pending} className={primary("cream")}>
              {pending ? "Opening Stripe…" : checkoutButtonLabel(total, per, trialDays)} <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          )}
          <Link href="/pricing" className={secondary("cream")}>Back to pricing</Link>
        </div>
      )}

      <p className="mt-10 font-mono text-[10px] uppercase tracking-[0.12em] text-black/50">Card details go to Stripe, never to Uncoil · Cancel any time</p>
    </CheckoutShell>
  );
}

function Fact({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div>
      <dt className={`${LABEL} text-black/55`}>{label}</dt>
      <dd className="mt-2 font-pixel text-2xl leading-none tracking-[-0.05em]">{value}</dd>
      <dd className="mt-1 font-mono text-[11px] text-black/60">{sub}</dd>
    </div>
  );
}

export default function PricingCheckoutPage() {
  return <Suspense fallback={null}><PricingCheckout /></Suspense>;
}
