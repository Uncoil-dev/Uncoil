import type { BillingInterval, PaidPlan } from "./billing-links.ts";

// Single source of truth for the landing, pricing and checkout pages.
export type PlanId = "free" | PaidPlan;

export type Plan = {
  id: PlanId;
  name: string;
  monthly: number;
  spanLimit: number;
  spans: string;
  retention: string;
  members: string;
  projects: string;
  line: string;
  features: readonly string[];
};

export const plans: readonly Plan[] = [
  { id: "free", name: "Free", monthly: 0, spanLimit: 10_000, spans: "10k", retention: "7 days", members: "1", projects: "2", line: "Try it on a real agent.", features: ["Trace viewer", "Cost visibility", "Ready-made Ask AI questions", "Community support"] },
  { id: "pro", name: "Pro", monthly: 19, spanLimit: 200_000, spans: "200k", retention: "30 days", members: "3", projects: "3", line: "For a builder shipping agents.", features: ["Alerts (email + Slack)", "Ask AI, any question", "Evaluations + datasets", "Prompt versions"] },
  { id: "team", name: "Team", monthly: 39, spanLimit: 1_000_000, spans: "1m", retention: "90 days", members: "10", projects: "Unlimited", line: "For teams running agents in prod.", features: ["Release gates", "Collaboration + reviews", "Priority support"] },
];

/** Pricing page title; the free span allowance comes from the Free plan. */
export function pricingPageTitle() {
  return `Pricing: ${plans[0].spanLimit.toLocaleString("en-US")} free spans a month`;
}

export const ANNUAL_DISCOUNT = 0.2;

// Annual prices are the 20% discount rounded down to whole dollars a month ($19 -> $15, $39 -> $31).
export function monthlyPrice(plan: Plan, interval: BillingInterval) {
  return interval === "annual" ? Math.floor(plan.monthly * (1 - ANNUAL_DISCOUNT) + 1e-9) : plan.monthly;
}

export function formatPrice(value: number) {
  return `$${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

export function planById(id: PlanId) {
  return plans.find((plan) => plan.id === id) ?? plans[1];
}

/** Smallest plan whose monthly span limit covers the estimate; null means Enterprise. */
export function planForSpans(spans: number): Plan | null {
  return plans.find((plan) => spans <= plan.spanLimit) ?? null;
}

/** The founding deal: the first 20 paying teams get this much off for as long as they stay. */
export const FOUNDING_DISCOUNT = 0.4;
export const FOUNDING_CODE = "FOUNDING40";

/** Monthly price after the founding deal, in dollars and cents ($19 -> $11.40). */
export function foundingPrice(plan: Plan) {
  return Math.round(plan.monthly * (1 - FOUNDING_DISCOUNT) * 100) / 100;
}

/** What one span costs on a paid plan used to its full monthly allowance ($19 / 200k = $0.000095). */
export function pricePerSpan(plan: Plan) {
  return plan.monthly / plan.spanLimit;
}
