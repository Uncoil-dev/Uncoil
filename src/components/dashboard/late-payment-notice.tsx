"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { ArrowRight } from "lucide-react";

import { api } from "convex/_generated/api";
import { openBillingPortal } from "@/components/dashboard/billing-portal-button";
import { latePayment, latePaymentText, type LatePayment } from "@/lib/late-payment";

/** The signed-in person's open payment, or null. Live, so it clears as soon as the payment works. */
export function useLatePayment(): LatePayment | null {
  const state = useQuery(api.latePayment.mine, {});
  const [now] = useState(() => Date.now());
  return latePayment(state, now);
}

/** Tells the person who pays that a payment failed, when they move to Free, and opens the billing portal. Teammates never see it. */
export function LatePaymentNotice({ projectId }: { projectId?: string }) {
  const late = useLatePayment();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!late) return null;
  const text = latePaymentText(late);
  const open = async () => {
    setPending(true);
    setFailed(false);
    if (await openBillingPortal(projectId)) return;
    setPending(false);
    setFailed(true);
  };
  // Hex text color: the dashboard shell turns the text-black class pale, which is unreadable on yellow.
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 border-b border-black bg-[#f4d44d] px-5 py-3 font-mono text-[12px] leading-5 text-[#090909]">
      <p className="min-w-0 flex-1 basis-72">
        <strong className="font-semibold">{text.failed}</strong> {text.next}
        {failed ? <span role="alert" className="block">The billing portal did not open. Try again, or write to kb@uncoil.dev.</span> : null}
      </p>
      <button type="button" onClick={open} disabled={pending} className="inline-flex min-h-10 items-center gap-2 bg-black px-3 py-2 text-[11px] uppercase tracking-[0.12em] text-white hover:bg-black/85 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black">
        {pending ? "Opening…" : "Update card"} <ArrowRight className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
