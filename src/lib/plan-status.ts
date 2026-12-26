const ENDED: readonly string[] = ["canceled", "incomplete_expired"];

/** Whether Stripe is done with a subscription for good. An ended one never charges again and cannot be reopened in the portal. */
export function planEnded(status: string | null | undefined) {
  return ENDED.includes(status ?? "");
}

/** Whether a subscription is a plan the person has, also a late or paused one. An unfinished first payment bought nothing yet. */
export function planHeld(status: string | null | undefined) {
  return !planEnded(status) && status !== "incomplete";
}
