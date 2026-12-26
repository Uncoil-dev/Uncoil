"use client";

import Link from "next/link";
import { Suspense, useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { CheckoutShell } from "@/components/checkout/checkout-shell";
import { useConvexAuthReadiness } from "@/hooks/use-convex-auth-readiness";
import { H3, LABEL, primary, secondary } from "@/components/marketing/home/ui";

/**
 * Return page for a payment made before signing in (older pricing links and Stripe receipts).
 * Signed out: sign up or in first. Signed in: the plan goes on the account and the Projects page opens.
 */
function Welcome() {
  const router = useRouter();
  const sessionId = useSearchParams().get("session_id") ?? "";
  const auth = useConvexAuthReadiness();
  const [error, setError] = useState("");
  const started = useRef(false);
  const returnPath = `/pricing/checkout/welcome?session_id=${encodeURIComponent(sessionId)}`;
  const valid = sessionId.startsWith("cs_");

  /** Links the payment, then opens Projects. Resolves to an error message when it could not. */
  async function claim(): Promise<string> {
    try {
      const response = await fetch("/api/stripe/claim", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) return data.error ?? "Could not link your payment.";
      router.replace("/dashboard/projects?checkout=success");
      return "";
    } catch {
      return "Could not link your payment.";
    }
  }

  const start = useEffectEvent(() => {
    if (started.current || !valid || auth.status === "loading" || auth.status === "error") return;
    started.current = true;
    if (auth.status === "unauthenticated") router.replace(`/sign-up?redirect_url=${encodeURIComponent(returnPath)}`);
    else void claim().then(setError);
  });
  useEffect(() => start(), [auth.status, valid]);

  const heading = !valid ? "No payment found." : error ? "Payment not linked yet." : "Adding your plan…";
  return (
    <CheckoutShell>
      <p className={`${LABEL} text-black/60`}>Uncoil · after checkout</p>
      <h1 className={`${H3} mt-5`} aria-live="polite">{heading}</h1>
      <p className="mt-6 text-sm leading-6 text-black/70">
        {!valid
          ? "This link is missing its payment. If you have paid, write to us with your receipt, or go back to pricing."
          : error
            ? `${error} Your payment is safe.`
            : "Your plan goes on your account and covers all your projects. The Projects page opens next."}
      </p>
      {!valid || error ? (
        <div className="mt-8 flex flex-wrap gap-4">
          {valid ? <button type="button" onClick={() => { setError(""); void claim().then(setError); }} className={primary("cream")}>Try again <ArrowRight className="size-4" aria-hidden="true" /></button> : null}
          <Link href={valid ? "/dashboard/projects" : "/pricing"} className={secondary("cream")}>{valid ? "Open Projects" : "Back to pricing"}</Link>
        </div>
      ) : (
        <div className="mt-8 h-1.5 w-full overflow-hidden bg-black/10" role="progressbar" aria-label="Adding your plan">
          <div className="h-full w-1/3 bg-black motion-safe:animate-pulse" />
        </div>
      )}
    </CheckoutShell>
  );
}

export default function CheckoutWelcomePage() {
  return <Suspense fallback={null}><Welcome /></Suspense>;
}
