import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getStripe, isCancelling, planForSubscription } from "@/lib/stripe";
import { getDeploymentRegion } from "@/lib/regions";

/** Pay-first checkout: link a paid, unclaimed Stripe session to the account of the person who just signed in. */
export async function POST(request: Request) {
  try {
    if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
    const body = await request.json() as { sessionId?: string };
    if (!body.sessionId?.startsWith("cs_")) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const client = await getAuthedConvexClient();
    const account = await client.query(api.billing.getMyBillingAccount, {});
    if (!account) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(body.sessionId, { expand: ["subscription"] });
    if (session.metadata?.guest !== "1" || session.metadata?.uncoilRegion !== getDeploymentRegion()) return NextResponse.json({ error: "This payment cannot be linked" }, { status: 400 });
    if (session.status !== "complete" || session.payment_status === "unpaid" || !session.customer || !session.subscription || typeof session.subscription === "string") {
      return NextResponse.json({ error: "Payment is not finished yet. Try again in a moment." }, { status: 409 });
    }
    const subscription = session.subscription;
    // Opening the link again after it worked is fine; anyone else gets refused.
    if (subscription.metadata.ownerId === account.ownerId) return NextResponse.json({ ok: true });
    if (subscription.metadata.ownerId || subscription.metadata.projectId) return NextResponse.json({ error: "This payment is already linked to an account" }, { status: 409 });
    if (account.stripeSubscriptionId && account.stripeSubscriptionStatus !== "canceled") return NextResponse.json({ error: "Your account already has a plan" }, { status: 409 });
    const customerId = String(session.customer);
    const syncSecret = process.env.STRIPE_SYNC_SECRET;
    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!syncSecret || !convexUrl) return NextResponse.json({ error: "Billing sync not configured" }, { status: 503 });

    // Read the plan before anything changes, so a failure here can simply be tried again.
    const planTier = await planForSubscription(stripe, subscription);
    // Mark it claimed first so a second request cannot reuse the same payment.
    await stripe.subscriptions.update(subscription.id, { metadata: { ownerId: account.ownerId, guest: "" } });
    await stripe.customers.update(customerId, { metadata: { ownerId: account.ownerId, uncoilRegion: getDeploymentRegion() } });
    const item = subscription.items.data[0];
    await new ConvexHttpClient(convexUrl).mutation(api.billing.syncSubscription, {
      syncSecret,
      ownerId: account.ownerId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: subscription.id,
      status: subscription.status,
      stripePriceId: item?.price.id,
      planTier,
      currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : undefined,
      cancelAtPeriodEnd: isCancelling(subscription),
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Stripe claim failed", error);
    return NextResponse.json({ error: "Could not link your payment. Contact support with your receipt." }, { status: 502 });
  }
}
