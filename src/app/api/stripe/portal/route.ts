import { NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { getAuthedConvexClient } from "@/lib/convex-server";
import { getStripe } from "@/lib/stripe";
import { getPublicOrigin } from "@/lib/public-origin";

export async function POST(request: Request) {
  if (!process.env.STRIPE_SECRET_KEY) return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
  const stripe = getStripe();
  const { projectId } = await request.json() as { projectId?: string };
  const client = await getAuthedConvexClient();
  // The project only decides which page to come back to. Someone who can't manage it, or has no project left, still gets their own billing and returns to the Projects page.
  const project = projectId ? await client.query(api.projects.getProjectForAdmin, { projectId: projectId as Id<"projects"> }) : null;
  // The plan belongs to the signed-in person's account, so the portal opens their own Stripe customer and never the one of whoever bought an older plan for this project.
  const account = await client.query(api.billing.getMyBillingAccount, {});
  const customer = account?.stripeCustomerId;
  if (!customer) return NextResponse.json({ error: "No Stripe customer exists for this account" }, { status: 404 });
  const origin = getPublicOrigin(request);
  const session = await stripe.billingPortal.sessions.create({ customer, return_url: project ? `${origin}/dashboard/${projectId}/billing` : `${origin}/dashboard/projects` });
  return NextResponse.json({ url: session.url });
}
