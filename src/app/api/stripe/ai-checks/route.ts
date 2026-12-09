import { NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getStripe } from "@/lib/stripe";
import { getDeploymentRegion } from "@/lib/regions";
import { getPublicOrigin } from "@/lib/public-origin";
import { aiCheckPack } from "@/lib/ai-check-packs";

/** Opens a one-time Stripe checkout for a prepaid AI check pack. The webhook adds the checks once the payment is in. */
export async function POST(request: Request) {
  try {
    if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
    const body = await request.json() as { projectId?: string; pack?: string };
    const pack = aiCheckPack(body.pack);
    if (!pack || !body.projectId) return NextResponse.json({ error: "Invalid top-up request" }, { status: 400 });
    const projectId = body.projectId as Id<"projects">;
    const client = await getAuthedConvexClient();
    const project = await client.query(api.projects.getProjectForAdmin, { projectId });
    if (!project) return NextResponse.json({ error: "Project not found or admin access required" }, { status: 403 });

    const stripe = getStripe();
    const region = getDeploymentRegion();
    let customer = project.stripeCustomerId ?? undefined;
    if (!customer) {
      customer = (await stripe.customers.create({ name: project.name, metadata: { projectId, uncoilRegion: region } })).id;
      await client.mutation(api.billing.attachCustomer, { projectId, stripeCustomerId: customer });
    }
    const origin = getPublicOrigin(request);
    const metadata = { projectId, kind: "ai_checks", pack: pack.id, uncoilRegion: region };
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        managed_payments: { enabled: true },
        customer,
        client_reference_id: projectId,
        line_items: [{
          quantity: 1,
          // AI as a service, business use: a product tax code Managed Payments accepts.
          price_data: { currency: "usd", unit_amount: pack.priceCents, product_data: { name: `Uncoil AI checks: ${pack.checks.toLocaleString("en-US")}`, tax_code: "txcd_10105002" } },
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
