import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getStripe, stripePriceIds } from "@/lib/stripe";
import { createAccountCustomer, keepOnlyCheckout, runningPlan } from "@/lib/stripe-checkout";
import { syncPlan } from "@/lib/stripe-sync";
import { getDeploymentRegion } from "@/lib/regions";
import { getPublicOrigin } from "@/lib/public-origin";
import { planHeld } from "@/lib/plan-status";
import { trialDaysFor } from "@/lib/checkout-trial";

const ALREADY_PAID = "You already have a plan at Stripe. It can take a minute to show here.";
const UNFINISHED = "Your last payment did not finish, so nothing was bought. Finish it in the Stripe tab you had open, or try again tomorrow, when Stripe has closed it.";

export async function POST(request: Request) {
  try {
    if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
  const stripe = getStripe();
  const region = getDeploymentRegion();
  const body = await request.json() as { projectId?: string; plan?: "pro" | "team"; interval?: "monthly" | "annual" };
  if (!body.plan || !body.interval || !["pro", "team"].includes(body.plan) || !["monthly", "annual"].includes(body.interval)) return NextResponse.json({ error: "Invalid checkout request" }, { status: 400 });
  // Pay-first: not signed in yet. The customer pays, then signs up and the plan lands on their new account.
  // Signed in: the plan goes on the person's account and covers all their projects. projectId only picks the page to return to.
  const client = await getAuthedConvexClient().catch(() => null);
  const account = client ? await client.query(api.billing.getMyBillingAccount, {}) : null;
  const guest = !account;
  const projectId = body.projectId;
  // The plan lands on the payer's own account, so only a project's owner can pay for the plan that covers it, and nobody
  // pays for one that the workspace owner's plan already covers.
  if (client && account && projectId) {
    const project = await client.query(api.projects.getProjectForAdmin, { projectId: projectId as Id<"projects"> });
    if (!project) return NextResponse.json({ error: "Project not found or admin access required" }, { status: 403 });
    if (project.workspacePlanOwnerId && project.workspacePlanOwnerId !== account.ownerId) return NextResponse.json({ error: "The workspace owner's plan already covers this project, so you don't need to buy one. Ask them if it needs a bigger plan." }, { status: 409 });
    if (project.ownerId && project.ownerId !== account.ownerId) return NextResponse.json({ error: "Only the person who created this project can pay for its plan. If you created the workspace, choose Team on the pricing page: it covers your teammates' projects too." }, { status: 403 });
  }
  if (account?.stripeSubscriptionId && planHeld(account.stripeSubscriptionStatus)) {
    return NextResponse.json({ error: "Manage the existing subscription in the billing portal" }, { status: 409 });
  }
  const price = stripePriceIds[body.plan][body.interval];
  if (!price) return NextResponse.json({ error: "Stripe price is not configured" }, { status: 503 });

  let customer = account?.stripeCustomerId ?? undefined;
  if (client && account && !customer) {
    customer = await createAccountCustomer(stripe, account.ownerId, region);
    await client.mutation(api.billing.attachCustomer, { syncSecret: process.env.STRIPE_SYNC_SECRET ?? "", ownerId: account.ownerId, stripeCustomerId: customer });
  }
  const running = customer ? await runningPlan(stripe, customer) : null;
  if (running) {
    if (!planHeld(running.status)) return NextResponse.json({ error: UNFINISHED }, { status: 409 });
    // Stripe has a plan we don't show, so save it now instead of waiting for Stripe's next message about it.
    const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (convexUrl) await syncPlan({ stripe, client: new ConvexHttpClient(convexUrl), syncSecret: process.env.STRIPE_SYNC_SECRET ?? "" }, running.id).catch((error) => console.error("Could not save a running plan", error));
    return NextResponse.json({ error: ALREADY_PAID }, { status: 409 });
  }
  const origin = getPublicOrigin(request);
  const plan = body.plan;
  const trialDays = trialDaysFor(account);
  const owner: Record<string, string> = account ? { ownerId: account.ownerId } : { guest: "1" };
  // Paid from the app: back to that project's billing. Paid from pricing: on to the Projects page, or back to the checkout page on a cancel.
  const inApp = projectId ? `${origin}/dashboard/${encodeURIComponent(projectId)}/billing` : null;
  const success = inApp ? `${inApp}?checkout=success` : `${origin}/dashboard/projects?checkout=success`;
  const cancel = inApp ? `${inApp}?checkout=cancelled` : `${origin}/pricing/checkout?plan=${plan}&interval=${body.interval}&cancelled=1`;
  // Stripe shows its own promotion code box, so customers type codes (for example FOUNDING40) there.
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      managed_payments: { enabled: true },
      ...(customer ? { customer } : {}),
      line_items: [{ price, quantity: 1 }],
      allow_promotion_codes: true,
      ...(account ? { client_reference_id: account.ownerId } : {}),
      metadata: { ...owner, plan, uncoilRegion: region },
      subscription_data: { ...(trialDays ? { trial_period_days: trialDays, trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } } } : {}), metadata: { ...owner, plan, uncoilRegion: region }, billing_mode: { type: "flexible" } },
      success_url: guest ? `${origin}/pricing/checkout/welcome?session_id={CHECKOUT_SESSION_ID}` : success,
      cancel_url: guest ? `${origin}/pricing` : cancel,
      integration_identifier: "uncoil_checkout_qplmzvka",
    },
    { apiVersion: "2026-02-25.preview" },
  );
    if (customer && !(await keepOnlyCheckout(stripe, customer, session))) return NextResponse.json({ error: ALREADY_PAID }, { status: 409 });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Stripe checkout session creation failed", error);
    const message = error instanceof Error ? error.message : "Checkout is unavailable right now.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
