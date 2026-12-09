import Stripe from "stripe";
import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getStripe, planForPrice } from "@/lib/stripe";
import { getDeploymentRegion } from "@/lib/regions";

// The project this event refers to no longer exists, so a retry can never succeed.
// Acknowledge it (200) so Stripe stops redelivering; real failures still throw and return 500.
function skippedMissingProject(event: Stripe.Event) {
  console.warn(JSON.stringify({ level: "warn", msg: "stripe webhook: billing project not found, event dropped", eventId: event.id, eventType: event.type }));
  return NextResponse.json({ received: true, skipped: "project-not-found" });
}

export async function POST(request: Request) {
  if (!process.env.STRIPE_SECRET_KEY) return new NextResponse("Stripe is not configured", { status: 503 });
  const stripe = getStripe();
  const signature = request.headers.get("stripe-signature");
  if (!signature || !process.env.STRIPE_WEBHOOK_SECRET) return new NextResponse("Webhook not configured", { status: 503 });
  let event: Stripe.Event;
  try { event = stripe.webhooks.constructEvent(await request.text(), signature, process.env.STRIPE_WEBHOOK_SECRET); }
  catch { return new NextResponse("Invalid signature", { status: 400 }); }

  const eventRegion = "metadata" in event.data.object
    ? (event.data.object.metadata as Record<string, string> | null)?.uncoilRegion
    : undefined;
  if (eventRegion && eventRegion !== getDeploymentRegion()) {
    return new NextResponse("Event belongs to another Uncoil region", { status: 409 });
  }

  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  const syncSecret = process.env.STRIPE_SYNC_SECRET;
  if (!convexUrl || !syncSecret) return new NextResponse("Billing sync not configured", { status: 503 });
  const client = new ConvexHttpClient(convexUrl);

  // Prepaid AI check top-ups are one-time payments: add the pack once the money is in (cards at once, bank debits later).
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object;
    if (session.metadata?.kind === "ai_checks") {
      if (session.payment_status !== "paid" || !session.client_reference_id) return NextResponse.json({ received: true });
      const result = await client.mutation(api.billing.addAiCheckTopup, {
        syncSecret,
        projectId: session.client_reference_id as Id<"projects">,
        pack: session.metadata.pack ?? "",
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : undefined,
      });
      if (result.reason === "project-not-found") return skippedMissingProject(event);
      return NextResponse.json({ received: true });
    }
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    // Pay-first checkout: no project exists yet. The welcome page claims it after sign-up.
    if (!session.client_reference_id) return NextResponse.json({ received: true, deferred: "guest" });
    const result = await client.mutation(api.billing.syncSubscription, {
      syncSecret,
      ignoreMissing: true,
      projectId: session.client_reference_id as Id<"projects">,
      stripeCustomerId: String(session.customer),
      stripeSubscriptionId: session.subscription ? String(session.subscription) : undefined,
    });
    if (result && !result.synced) return skippedMissingProject(event);
  }
  if (["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    const subscription = event.data.object as Stripe.Subscription;
    const item = subscription.items.data[0];
    if (subscription.metadata.guest === "1" && !subscription.metadata.projectId) return NextResponse.json({ received: true, deferred: "guest" });
    const result = await client.mutation(api.billing.syncSubscription, {
      syncSecret,
      ignoreMissing: true,
      projectId: subscription.metadata.projectId as Id<"projects"> | undefined,
      stripeCustomerId: String(subscription.customer),
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
      stripePriceId: item?.price.id,
      planTier: planForPrice(item?.price.id),
      currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : undefined,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      eventCreated: event.created,
    });
    if (result && !result.synced) return skippedMissingProject(event);
  }
  // A refunded top-up payment takes back the checks it no longer pays for; other refunds match no top-up and change nothing.
  if (event.type === "charge.refunded") {
    const charge = event.data.object;
    if (charge.payment_intent && charge.amount > 0) {
      await client.mutation(api.billing.refundAiCheckTopup, { syncSecret, stripePaymentIntentId: String(charge.payment_intent), refundedShare: charge.amount_refunded / charge.amount });
    }
  }
  return NextResponse.json({ received: true });
}
