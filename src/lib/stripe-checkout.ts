import type Stripe from "stripe";

const ENDED = new Set<string>(["canceled", "incomplete_expired"]);
// AI check levels are subscriptions of their own beside the plan, so they never stand in for one.
const isPlan = (item: { metadata: Stripe.Metadata | null }) => item.metadata?.kind !== "ai_checks_level";

/** Makes the Stripe customer of an account. The key is per person, so two tabs or two routes at once get the same customer. */
export async function createAccountCustomer(stripe: Stripe, ownerId: string, region: string) {
  const customer = await stripe.customers.create({ metadata: { ownerId, uncoilRegion: region } }, { idempotencyKey: `account-customer-${region}-${ownerId}` });
  return customer.id;
}

/** Whether Stripe has a plan for this customer that has not ended. Our own copy lags until Stripe's events arrive. */
export async function hasRunningPlan(stripe: Stripe, customer: string) {
  for await (const subscription of stripe.subscriptions.list({ customer, status: "all", limit: 100 })) {
    if (isPlan(subscription) && !ENDED.has(subscription.status)) return true;
  }
  return false;
}

/**
 * Leaves `session` as the customer's only open plan checkout, so two tabs cannot both be paid. Returns false, with
 * `session` closed too, when another checkout was paid in the meantime. If Stripe fails, `session` is closed and the error passed on.
 */
export async function keepOnlyCheckout(stripe: Stripe, customer: string, session: { id: string }) {
  let alone = false;
  try {
    for await (const other of stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })) {
      if (other.id === session.id || other.mode !== "subscription" || !isPlan(other)) continue;
      try {
        await stripe.checkout.sessions.expire(other.id);
      } catch (error) {
        // Another tab may have closed it first. One that is still open could be paid as well as ours; a paid one shows up below.
        if ((await stripe.checkout.sessions.retrieve(other.id)).status === "open") throw error;
      }
    }
    alone = !(await hasRunningPlan(stripe, customer));
    return alone;
  } finally {
    if (!alone) await stripe.checkout.sessions.expire(session.id).catch((error) => console.error("Could not close a Stripe checkout", error));
  }
}
