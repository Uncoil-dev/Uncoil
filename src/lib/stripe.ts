import "server-only";
import Stripe from "stripe";

let stripeClient: Stripe | undefined;

export function getStripe() {
  const apiKey = process.env.STRIPE_SECRET_KEY;
  if (!apiKey) throw new Error("Stripe is not configured");
  // Keep requests pinned to the API version in use today. The SDK types only accept
  // its own newest literal, so the cast is intentional and must not be "fixed" by bumping.
  stripeClient ??= new Stripe(apiKey, { apiVersion: "2026-08-26.dahlia" as Stripe.LatestApiVersion });
  return stripeClient;
}

export const stripePriceIds = {
  pro: { monthly: process.env.STRIPE_PRICE_PRO_MONTHLY, annual: process.env.STRIPE_PRICE_PRO_ANNUAL },
  team: { monthly: process.env.STRIPE_PRICE_TEAM_MONTHLY, annual: process.env.STRIPE_PRICE_TEAM_ANNUAL },
} as const;

export function planForPrice(priceId: string | null | undefined) {
  if (!priceId) return undefined;
  if ([stripePriceIds.pro.monthly, stripePriceIds.pro.annual].includes(priceId)) return "pro" as const;
  if ([stripePriceIds.team.monthly, stripePriceIds.team.annual].includes(priceId)) return "team" as const;
  return undefined;
}

/**
 * The plan a subscription's price pays for. A price that is not one of the configured four (an older yearly price the
 * billing portal still offers, say) is matched by its Stripe product, so the customer gets the plan they pay for.
 */
export async function planForSubscriptionPrice(stripe: Stripe, price: Stripe.Price | undefined) {
  const known = planForPrice(price?.id);
  if (known || !price) return known;
  const productId = (product: Stripe.Price["product"]) => (typeof product === "string" ? product : product.id);
  for (const plan of ["pro", "team"] as const) {
    const configured = stripePriceIds[plan].monthly ?? stripePriceIds[plan].annual;
    if (configured && productId((await stripe.prices.retrieve(configured)).product) === productId(price.product)) return plan;
  }
  console.error(JSON.stringify({ event: "billing.unknown_price", price: price.id }));
  return undefined;
}

/**
 * Whether a subscription is set to end. The customer portal cancels by setting `cancel_at` (a date) and leaves
 * `cancel_at_period_end` false, so both count.
 */
export function isCancelling(subscription: { cancel_at_period_end: boolean; cancel_at?: number | null }): boolean {
  return subscription.cancel_at_period_end || subscription.cancel_at != null;
}
