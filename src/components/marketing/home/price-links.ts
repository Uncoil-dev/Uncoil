import { pricingCheckoutHref } from "../../../lib/billing-links.ts";
import { plans, type Plan } from "../../../lib/pricing-plans.ts";

/** Where a plan on the homepage price strip leads: sign-up for Free, monthly checkout for a paid plan. */
export function planPath(id: Plan["id"]): string {
  return id === "free" ? "/sign-up" : pricingCheckoutHref(id, "monthly");
}

/** What the plan's link says it does. */
export function planAction(plan: Pick<Plan, "id" | "name">): string {
  return plan.id === "free" ? "Start free" : `Choose ${plan.name}`;
}

/** "7 days" → 7. */
export function retentionDays(plan: Pick<Plan, "retention">) {
  return Number.parseInt(plan.retention, 10) || 0;
}

/**
 * How many of the 12 meter blocks a plan's monthly spans fill: log-scaled from 1k (none) to the
 * largest plan (all 12), so 10k, 200k and 1m read as clearly different steps.
 */
export function spanBlocks(spanLimit: number, top = Math.max(...plans.map((p) => p.spanLimit))) {
  const at = (n: number) => Math.log10(Math.max(n, 1000)) - 3;
  return Math.max(1, Math.round((at(spanLimit) / at(top)) * 12));
}
