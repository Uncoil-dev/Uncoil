type SubscriptionState = { status: string; cancel_at_period_end: boolean; cancel_at?: number | null };
type RequestOptions = { timeout: number; maxNetworkRetries: number };
type SubscriptionsClient = {
  subscriptions: {
    retrieve: (id: string, params: object, options: RequestOptions) => Promise<SubscriptionState>;
    update: (id: string, params: { cancel_at_period_end: boolean }, options: RequestOptions) => Promise<unknown>;
  };
};

/** Someone is waiting on the delete button, and Stripe's own default is 80 seconds per try. */
const QUICK: RequestOptions = { timeout: 10_000, maxNetworkRetries: 1 };

/** Stripe no longer has this subscription. Asking with a key for the wrong mode gives the same code, so that is told apart. */
function isGone(error: unknown) {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  return code === "resource_missing" && !/similar object exists/i.test(message ?? "");
}

/**
 * Stops a deleted project's subscription from renewing. The customer keeps what they paid for
 * until the period ends, and no further invoice is raised. Returns true only when the subscription is known
 * not to renew, so callers must not treat the deletion as finished on false. A failure is logged and never thrown.
 */
export async function cancelProjectSubscription(
  stripe: SubscriptionsClient | null,
  subscriptionId: string,
  projectId: string,
): Promise<boolean> {
  try {
    if (!stripe) throw new Error("Stripe is not configured");
    const current = await stripe.subscriptions.retrieve(subscriptionId, {}, QUICK);
    // A project keeps the id of a level its owner stopped earlier, and Stripe refuses changes to an ended subscription.
    const ended = current.status === "canceled" || current.status === "incomplete_expired";
    if (!ended && !current.cancel_at_period_end && current.cancel_at == null) {
      await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true }, QUICK);
    }
    return true;
  } catch (error) {
    if (isGone(error)) {
      // Logged because a key for another Stripe account gives the same answer.
      console.warn(JSON.stringify({ event: "project_delete.subscription_unknown_to_stripe", projectId, subscriptionId }));
      return true;
    }
    console.error(
      JSON.stringify({
        event: "project_delete.subscription_cancel_failed",
        projectId,
        subscriptionId,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    return false;
  }
}
