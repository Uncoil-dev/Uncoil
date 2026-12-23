import type { BillingInterval, PaidPlan } from "./billing-links.ts";
import { AI_CHECKS_ON_SALE } from "./ai-check-packs.ts";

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

const MORE_CHECKS = AI_CHECKS_ON_SALE ? ", more prepaid" : "";

export const plans: readonly Plan[] = [
  { id: "free", name: "Free", monthly: 0, spanLimit: 50_000, spans: "50k", retention: "30 days", members: "2", projects: "2", line: "Try it on a real agent.", features: ["Trace viewer", "Cost visibility", "Ready-made Ask AI questions", "50 AI checks a day", "Community support"] },
  { id: "pro", name: "Pro", monthly: 19, spanLimit: 200_000, spans: "200k", retention: "90 days", members: "3", projects: "3", line: "For a builder shipping agents.", features: ["Alerts (email + Slack)", "Ask AI, any question", "Evaluations + datasets", `2,000 AI checks a month${MORE_CHECKS}`, "Prompt versions"] },
  { id: "team", name: "Team", monthly: 39, spanLimit: 1_000_000, spans: "1m", retention: "90 days", members: "10", projects: "10", line: "For teams running agents in prod.", features: ["Release gates", "Collaboration + reviews", "Company sign-in (SAML SSO)", `5,000 AI checks a month${MORE_CHECKS}`, "Priority support"] },
];

/** "3 projects": one plan covers this many projects on the account, all sharing its monthly spans. */
export function projectsLabel(plan: Plan) {
  return `${plan.projects} project${plan.projects === "1" ? "" : "s"}`;
}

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
