const ENDED: readonly string[] = ["canceled", "incomplete_expired"];

/** Whether Stripe is done with a subscription for good. An ended one never charges again and cannot be reopened in the portal. */
export function planEnded(status: string | null | undefined) {
  return ENDED.includes(status ?? "");
}

/** Whether a subscription goes on charging. An unfinished first payment does not, nor does a plan Stripe gave up collecting for. */
export function planCharges(status: string | null | undefined) {
  return ["active", "trialing", "past_due"].includes(status ?? "");
}
