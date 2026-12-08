type SubscriptionsClient = {
  subscriptions: {
    update: (id: string, params: { cancel_at_period_end: boolean }) => Promise<unknown>;
  };
};

/**
 * Stops a deleted project's subscription from renewing. The customer keeps what they paid for
 * until the period ends, and no further invoice is raised. A failure is logged and never thrown,
 * so it cannot block the deletion itself.
 */
export async function cancelProjectSubscription(
  stripe: SubscriptionsClient | null,
  subscriptionId: string | null | undefined,
  projectId: string,
): Promise<boolean> {
  if (!stripe || !subscriptionId) return false;
  try {
    await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
    return true;
  } catch (error) {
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
