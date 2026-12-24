import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { planHeld } from "@/lib/plan-status";
import { getStripe } from "@/lib/stripe";
import { closeOpenCheckouts, runningPlan } from "@/lib/stripe-checkout";
import { syncPlan } from "@/lib/stripe-sync";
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
    const customerId = String(session.customer);
    const syncSecret = process.env.STRIPE_SYNC_SECRET;
    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!syncSecret || !convexUrl) return NextResponse.json({ error: "Billing sync not configured" }, { status: 503 });
    const save = async (subscriptionId: string) => {
      const result = await syncPlan({ stripe, client: new ConvexHttpClient(convexUrl), syncSecret }, subscriptionId);
      if (result === "guest" || !result.synced) throw new Error(`Subscription ${subscriptionId} did not reach the account`);
    };
    // Opening the link again is fine, and finishes a first try that stopped halfway. Anyone else gets refused.
    if (subscription.metadata.ownerId === account.ownerId) {
      if (account.stripeSubscriptionId !== subscription.id) await save(subscription.id);
      return NextResponse.json({ ok: true });
    }
    if (subscription.metadata.ownerId || subscription.metadata.projectId) return NextResponse.json({ error: "This payment is already linked to an account" }, { status: 409 });
    if (account.stripeSubscriptionId && planHeld(account.stripeSubscriptionStatus)) return NextResponse.json({ error: "Your account already has a plan" }, { status: 409 });
    if (account.stripeCustomerId) {
      // The account may have a plan or an open checkout of its own at Stripe that we don't show yet.
      await closeOpenCheckouts(stripe, account.stripeCustomerId);
      const running = await runningPlan(stripe, account.stripeCustomerId);
      if (running && planHeld(running.status)) {
        await save(running.id);
        return NextResponse.json({ error: "Your account already has a plan" }, { status: 409 });
      }
    }

    // Mark it claimed first so a second request cannot reuse the same payment.
    await stripe.subscriptions.update(subscription.id, { metadata: { ownerId: account.ownerId, guest: "" } });
    await stripe.customers.update(customerId, { metadata: { ownerId: account.ownerId, uncoilRegion: getDeploymentRegion() } });
    await save(subscription.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Stripe claim failed", error);
    return NextResponse.json({ error: "Could not link your payment. Contact support with your receipt." }, { status: 502 });
  }
}
