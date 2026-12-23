import { NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { aiChecksForSale } from "@/lib/ai-checks-sale";
import { isAuthenticated } from "@/lib/auth-server";
import { getStripe } from "@/lib/stripe";
import { getDeploymentRegion } from "@/lib/regions";
import { getPublicOrigin } from "@/lib/public-origin";
import { AI_CHECK_LEVEL_PRICES, AI_CHECKS_ON_SALE, aiCheckLevelForCents, aiCheckPack } from "@/lib/ai-check-packs";
import { AI_CHECK_LEVELS } from "@/lib/plan-limits";

const notForSale = () => NextResponse.json({ error: AI_CHECKS_ON_SALE ? "AI checks can't be bought right now because Uncoil's AI isn't answering. That's a problem on our side, not your limit." : "AI checks aren't for sale right now." }, { status: 503 });

/** Whether AI checks can be bought now. Billing asks this when it opens. */
export async function GET() {
  if (!(await isAuthenticated())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ forSale: await aiChecksForSale() });
}

const AI_TAX_CODE = "txcd_10105002"; // AI as a service, business use: a product tax code Managed Payments accepts.

/**
 * Buys AI checks for a project, always paid before use.
 * `{ pack }` opens a one-time checkout for a prepaid pack; the webhook adds the checks once the payment is in.
 * `{ level }` sets the monthly AI check level, its own subscription beside the plan: new levels go through checkout,
 * changes apply only once the difference is paid, and 0 cancels it.
 */
export async function POST(request: Request) {
  try {
    if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
    const body = await request.json() as { projectId?: string; pack?: string; level?: number };
    const pack = aiCheckPack(body.pack);
    const level = typeof body.level === "number" && (AI_CHECK_LEVELS as readonly number[]).includes(body.level) ? body.level : undefined;
    if ((!pack && level === undefined) || !body.projectId) return NextResponse.json({ error: "Invalid AI check request" }, { status: 400 });
    const projectId = body.projectId as Id<"projects">;
    const client = await getAuthedConvexClient();
    const project = await client.query(api.projects.getProjectForAdmin, { projectId });
    if (!project) return NextResponse.json({ error: "Project not found or admin access required" }, { status: 403 });
    // Stopping a level (0) is always allowed, so a project back on Free can still cancel one.
    if (level && project.planTier !== "pro" && project.planTier !== "team") return NextResponse.json({ error: "Monthly AI check levels come with Pro or Team" }, { status: 403 });

    const stripe = getStripe();
    if (level !== undefined && project.aiCheckLevelSubscriptionId) {
      const current = await stripe.subscriptions.retrieve(project.aiCheckLevelSubscriptionId);
      if (current.status !== "canceled" && current.status !== "incomplete_expired") {
        if (level === 0) await stripe.subscriptions.cancel(current.id);
        else {
          const item = current.items.data[0];
          const items = [{ id: item.id, price_data: { currency: "usd", product: String(item.price.product), unit_amount: AI_CHECK_LEVEL_PRICES[level], recurring: { interval: "month" as const } } }];
          // Never prorate, so no credit is ever paid back for checks already used.
          // Higher: charged in full now and a new month starts, but only once that invoice is paid.
          // Lower: applies at once and bills at the lower price from the next month.
          if (level > aiCheckLevelForCents(item.price.unit_amount)) {
            if (!(await aiChecksForSale())) return notForSale();
            await stripe.subscriptions.update(current.id, { items, proration_behavior: "none", billing_cycle_anchor: { type: "now" }, payment_behavior: "pending_if_incomplete" });
          } else {
            await stripe.subscriptions.update(current.id, { items, proration_behavior: "none" });
          }
        }
        return NextResponse.json({ ok: true });
      }
    }
    if (level === 0) return NextResponse.json({ ok: true });
    // Never take money for checks that can't run. Lowering and stopping a level above always work.
    if (!(await aiChecksForSale())) return notForSale();

    const region = getDeploymentRegion();
    // Payments go to the buyer's own Stripe customer, the same one their plan uses.
    const account = await client.query(api.billing.getMyBillingAccount, {});
    let customer = account?.stripeCustomerId ?? project.stripeCustomerId ?? undefined;
    if (!customer && account) {
      customer = (await stripe.customers.create({ metadata: { ownerId: account.ownerId, uncoilRegion: region } })).id;
      await client.mutation(api.billing.attachCustomer, { syncSecret: process.env.STRIPE_SYNC_SECRET ?? "", ownerId: account.ownerId, stripeCustomerId: customer });
    }
    const origin = getPublicOrigin(request);
    const returnTo = `${origin}/dashboard/${projectId}/billing`;
    if (level) {
      const metadata = { projectId, kind: "ai_checks_level", level: String(level), uncoilRegion: region };
      const session = await stripe.checkout.sessions.create(
        {
          mode: "subscription",
          managed_payments: { enabled: true },
          customer,
          client_reference_id: projectId,
          line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: AI_CHECK_LEVEL_PRICES[level], recurring: { interval: "month" }, product_data: { name: "Uncoil monthly AI checks", tax_code: AI_TAX_CODE } } }],
          metadata,
          subscription_data: { metadata },
          success_url: `${returnTo}?level=success#ai-checks`,
          cancel_url: `${returnTo}#ai-checks`,
        },
        // Two clicks or tabs within the hour reuse one checkout, so a project never ends up with two level subscriptions.
        { apiVersion: "2026-02-25.preview", idempotencyKey: `ai-level-${projectId}-${level}-${Math.floor(Date.now() / 3_600_000)}` },
      );
      return NextResponse.json({ url: session.url });
    }
    if (!pack) return NextResponse.json({ error: "Invalid AI check request" }, { status: 400 });
    const metadata = { projectId, kind: "ai_checks", pack: pack.id, checks: String(pack.checks), uncoilRegion: region };
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        managed_payments: { enabled: true },
        customer,
        client_reference_id: projectId,
        line_items: [{
          quantity: 1,
          price_data: { currency: "usd", unit_amount: pack.priceCents, product_data: { name: `Uncoil AI checks: ${pack.checks.toLocaleString("en-US")}`, tax_code: AI_TAX_CODE } },
        }],
        metadata,
        payment_intent_data: { metadata },
        success_url: `${origin}/dashboard/${projectId}/billing?topup=success#ai-checks`,
        cancel_url: `${origin}/dashboard/${projectId}/billing#ai-checks`,
      },
      { apiVersion: "2026-02-25.preview" },
    );
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("Stripe AI check top-up checkout failed", error);
    return NextResponse.json({ error: "Checkout is unavailable right now." }, { status: 502 });
  }
}
