import { NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { planEnded } from "@/lib/plan-status";
import { getStripe, stripePriceIds } from "@/lib/stripe";
import { createAccountCustomer, hasRunningPlan, keepOnlyCheckout } from "@/lib/stripe-checkout";
import { getDeploymentRegion } from "@/lib/regions";
import { getPublicOrigin } from "@/lib/public-origin";
import { trialDaysFor } from "@/lib/checkout-trial";

const ALREADY_PAID = "You already have a plan at Stripe. It can take a minute to show here.";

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
  // The plan lands on the payer's own account. It covers their projects, and from Team up the workspaces they created, so
  // nobody else can pay for this project, and nobody pays for one that the workspace owner's plan already covers.
  if (client && account && projectId) {
    const project = await client.query(api.projects.getProjectForAdmin, { projectId: projectId as Id<"projects"> });
    if (!project) return NextResponse.json({ error: "Project not found or admin access required" }, { status: 403 });
    if (project.workspacePlanOwnerId && project.workspacePlanOwnerId !== account.ownerId) return NextResponse.json({ error: "The workspace owner's plan already covers this project, so you don't need to buy one. Ask them if it needs a bigger plan." }, { status: 409 });
    if (!project.canPayForPlan) return NextResponse.json({ error: "Only the person who created this project or this workspace can pay for its plan." }, { status: 403 });
    if (body.plan === "pro" && project.ownerId && project.ownerId !== account.ownerId) return NextResponse.json({ error: "A teammate created this project, and Pro only covers projects you created. Choose Team to cover the whole workspace." }, { status: 409 });
  }
  if (account?.stripeSubscriptionId && !planEnded(account.stripeSubscriptionStatus)) {
    return NextResponse.json({ error: "Manage the existing subscription in the billing portal" }, { status: 409 });
  }
  const price = stripePriceIds[body.plan][body.interval];
  if (!price) return NextResponse.json({ error: "Stripe price is not configured" }, { status: 503 });

  let customer = account?.stripeCustomerId ?? undefined;
  if (client && account && !customer) {
    customer = await createAccountCustomer(stripe, account.ownerId, region);
    await client.mutation(api.billing.attachCustomer, { syncSecret: process.env.STRIPE_SYNC_SECRET ?? "", ownerId: account.ownerId, stripeCustomerId: customer });
  }
  if (customer && await hasRunningPlan(stripe, customer)) return NextResponse.json({ error: ALREADY_PAID }, { status: 409 });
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
