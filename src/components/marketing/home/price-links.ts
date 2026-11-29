import { pricingCheckoutHref } from "../../../lib/billing-links.ts";
import type { Plan } from "../../../lib/pricing-plans.ts";

/** Where a plan on the homepage price strip leads: sign-up for Free, monthly checkout for a paid plan. */
export function planPath(id: Plan["id"]): string {
  return id === "free" ? "/sign-up" : pricingCheckoutHref(id, "monthly");
}

/** What the plan's link says it does. */
export function planAction(plan: Pick<Plan, "id" | "name">): string {
  return plan.id === "free" ? "Start free" : `Choose ${plan.name}`;
}
