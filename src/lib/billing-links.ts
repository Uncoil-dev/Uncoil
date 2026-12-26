export type PaidPlan = "pro" | "team";
export type BillingInterval = "monthly" | "annual";

// Pass projectId from in-app links so checkout covers the project the user is looking at.
export function pricingCheckoutHref(plan: PaidPlan, interval: BillingInterval, projectId?: string) {
  const base = `/pricing/checkout?plan=${plan}&interval=${interval}`;
  return projectId ? `${base}&project=${encodeURIComponent(projectId)}` : base;
}

/** The plan someone picked before they were sent to sign up, read from the page they return to. Null for any other page. */
export function checkoutChoice(returnPath: string | null | undefined): { plan: PaidPlan; interval: BillingInterval } | null {
  if (!returnPath?.startsWith("/pricing/checkout?")) return null;
  const query = new URLSearchParams(returnPath.slice(returnPath.indexOf("?")));
  const plan = query.get("plan");
  const interval = query.get("interval");
  if ((plan !== "pro" && plan !== "team") || (interval !== "monthly" && interval !== "annual")) return null;
  return { plan, interval };
}

// Picks the project checkout starts on: the requested one if the user owns it, else their first project.
export function initialCheckoutProjectId(requested: string | null, projects: ReadonlyArray<{ _id: string }> | undefined) {
  if (!projects?.length) return "";
  return projects.find((project) => project._id === requested)?._id ?? projects[0]._id;
}

// Rebuilds a checkout page link from the page's own query values, keeping the requested project when there is one.
export function checkoutPageHref(plan: PaidPlan, interval: BillingInterval, requestedProjectId: string | null) {
  return pricingCheckoutHref(plan, interval, requestedProjectId ?? undefined);
}

// Projects a paid pay-first checkout may attach to: the same rule the claim route enforces (no live subscription).
export function claimableProjects<T extends { stripeSubscriptionId?: string | null; stripeSubscriptionStatus?: string | null }>(projects: ReadonlyArray<T> | undefined): T[] {
  return (projects ?? []).filter((project) => !project.stripeSubscriptionId || project.stripeSubscriptionStatus === "canceled");
}
