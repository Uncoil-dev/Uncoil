import Stripe from "stripe";
import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getStripe, isCancelling, planForPrice } from "@/lib/stripe";
import { cancelProjectSubscription } from "@/lib/cancel-project-subscription";
import { getDeploymentRegion } from "@/lib/regions";
import { aiCheckLevelForCents } from "@/lib/ai-check-packs";
import { AI_CHECK_LEVELS } from "@/lib/plan-limits";

// The project this event refers to no longer exists, so a retry can never succeed.
// Acknowledge it (200) so Stripe stops redelivering; real failures still throw and return 500.
function skippedMissingProject(event: Stripe.Event) {
  console.warn(JSON.stringify({ level: "warn", msg: "stripe webhook: billing project not found, event dropped", eventId: event.id, eventType: event.type }));
  return NextResponse.json({ received: true, skipped: "project-not-found" });
}

/** Cancels a subscription; one that is already cancelled or gone is fine, anything else throws so Stripe retries the event. */
async function cancelIgnoringGone(stripe: Stripe, subscriptionId: string) {
  try {
    await stripe.subscriptions.cancel(subscriptionId);
  } catch (error) {
    const gone = error instanceof Stripe.errors.StripeError && (error.code === "resource_missing" || /(canceled|cancelled)/i.test(error.message));
    if (!gone) throw error;
  }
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
        checks: session.metadata.checks ? Number(session.metadata.checks) : undefined,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : undefined,
      });
      if (result.reason === "project-not-found") return skippedMissingProject(event);
      return NextResponse.json({ received: true });
    }
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    // A monthly AI check level is its own subscription; its subscription events set the level.
    if (session.metadata?.kind === "ai_checks_level") return NextResponse.json({ received: true });
    // Pay-first checkout: no account exists yet. The welcome page claims it after sign-up.
    const ownerId = session.metadata?.ownerId || undefined;
    if (!ownerId && !session.client_reference_id) return NextResponse.json({ received: true, deferred: "guest" });
    const result = await client.mutation(api.billing.syncSubscription, {
      syncSecret,
      ignoreMissing: true,
      ownerId,
      // Plans bought before they moved to the account name the project instead.
      projectId: ownerId ? undefined : session.client_reference_id as Id<"projects">,
      stripeCustomerId: String(session.customer),
      stripeSubscriptionId: session.subscription ? String(session.subscription) : undefined,
    });
    if (result && !result.synced) return skippedMissingProject(event);
  }
  if (["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"].includes(event.type)) {
    const subscription = event.data.object as Stripe.Subscription;
    if (subscription.metadata.kind === "ai_checks_level") {
      const result = await client.mutation(api.billing.setAiCheckLevel, {
        syncSecret,
        projectId: subscription.metadata.projectId as Id<"projects">,
        stripeSubscriptionId: subscription.id,
        status: subscription.status,
        // The paid price says the level, so an upgrade waiting on payment is not counted early.
        // A price that is no longer listed falls back to the level recorded when the subscription was bought.
        level: aiCheckLevelForCents(subscription.items.data[0]?.price.unit_amount) || (AI_CHECK_LEVELS as readonly number[]).find((level) => level === Number(subscription.metadata.level)) || 0,
        eventCreated: event.created,
      });
      if (result.projectDeleted && !(await cancelProjectSubscription(stripe, subscription.id, subscription.metadata.projectId))) {
        return new NextResponse("Subscription of a deleted project could not be stopped", { status: 500 });
      }
      if (!result.synced) return skippedMissingProject(event);
      // A second level bought for the same project (two checkouts at once) is cancelled so only one bills.
      if (result.cancelDuplicate) await cancelIgnoringGone(stripe, result.cancelDuplicate);
      return NextResponse.json({ received: true });
    }
    const item = subscription.items.data[0];
    if (subscription.metadata.guest === "1" && !subscription.metadata.projectId && !subscription.metadata.ownerId) return NextResponse.json({ received: true, deferred: "guest" });
    const result = await client.mutation(api.billing.syncSubscription, {
      syncSecret,
      ignoreMissing: true,
      ownerId: subscription.metadata.ownerId || undefined,
      projectId: subscription.metadata.projectId as Id<"projects"> | undefined,
      stripeCustomerId: String(subscription.customer),
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
      stripePriceId: item?.price.id,
      planTier: planForPrice(item?.price.id),
      currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : undefined,
      cancelAtPeriodEnd: isCancelling(subscription),
      eventCreated: event.created,
    });
    if (result && !result.synced) return skippedMissingProject(event);
    // The plan has ended, so the monthly AI check level must stop billing too. Any failure but "already gone" is retried.
    for (const id of result?.synced ? result.cancelAiCheckLevels : []) await cancelIgnoringGone(stripe, id);
  }
  // A disputed top-up payment is treated like a full refund.
  if (event.type === "charge.dispute.created") {
    const dispute = event.data.object;
    if (dispute.payment_intent) await client.mutation(api.billing.refundAiCheckTopup, { syncSecret, stripePaymentIntentId: String(dispute.payment_intent), refundedShare: 1 });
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
