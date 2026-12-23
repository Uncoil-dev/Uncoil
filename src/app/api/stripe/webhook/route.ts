import Stripe from "stripe";
import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { cancelProjectSubscription } from "@/lib/cancel-project-subscription";
import { getStripe } from "@/lib/stripe";
import { cancelIgnoringGone, changeAiCheckLevels, syncAiCheckLevel, syncPlan } from "@/lib/stripe-sync";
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
        checks: session.metadata.checks ? Number(session.metadata.checks) : undefined,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: session.payment_intent ? String(session.payment_intent) : undefined,
      });
      if (result.reason === "project-not-found") return skippedMissingProject(event);
      return NextResponse.json({ received: true });
    }
  }
  // Plans and AI check levels: the message names the subscription, and what we save is read from Stripe.
  const sync = { stripe, client, syncSecret };
  let plan: { id: string; projectId?: string } | undefined;
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    // A monthly AI check level is its own subscription; its subscription events set the level.
    if (session.metadata?.kind === "ai_checks_level") return NextResponse.json({ received: true });
    // Plans bought before they moved to the account name the project here.
    if (session.subscription) plan = { id: String(session.subscription), projectId: session.metadata?.ownerId ? undefined : session.client_reference_id ?? undefined };
  }
  if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscription = event.data.object;
    if (subscription.metadata.kind === "ai_checks_level") {
      const result = await syncAiCheckLevel(sync, subscription.id);
      if (result.projectDeleted && !(await cancelProjectSubscription(stripe, subscription.id, subscription.metadata.projectId))) {
        return new NextResponse("Subscription of a deleted project could not be stopped", { status: 500 });
      }
      if (!result.synced) return skippedMissingProject(event);
      // A second level bought for the same project (two checkouts at once) is cancelled so only one bills.
      if (result.cancelDuplicate) await cancelIgnoringGone(stripe, result.cancelDuplicate);
      return NextResponse.json({ received: true });
    }
    plan = { id: subscription.id };
  }
  if (plan) {
    const result = await syncPlan(sync, plan.id, plan.projectId);
    // Pay-first checkout: no account exists yet. The welcome page claims it after sign-up.
    if (result === "guest") return NextResponse.json({ received: true, deferred: "guest" });
    if (!result.synced) return skippedMissingProject(event);
    // The plan was cancelled, so the AI check levels that came with it stop too. After any other drop they run out by
    // themselves, and go on if the plan comes back. Any failure but "already gone" is retried.
    for (const id of result.cancelAiCheckLevels) await cancelIgnoringGone(stripe, id);
    await changeAiCheckLevels(stripe, { end: result.endAiCheckLevels, resume: result.resumeAiCheckLevels });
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
