import { formatPrice, plans } from "@/lib/pricing-plans";
import type { Answer } from "../types";

export const agentObservabilityCost: Answer = {
  slug: "how-much-does-ai-agent-observability-cost",
  question: "How much does AI agent observability cost?",
  title: "What agent observability costs",
  answer:
    "Uncoil charges one flat monthly price per plan, from free up to a team plan, with no charge per seat. The plan sets how many spans, how much history and how many members you get.",
  table: {
    caption: "Uncoil plans at a glance",
    columns: ["Plan", "Price a month", "Spans a month", "History", "Members"],
    rows: plans.map((plan) => [plan.name, formatPrice(plan.monthly), plan.spans, plan.retention, plan.members]),
  },
  points: [
    { heading: "Flat price, no seats", body: "Members are included up to the number in the plan. Adding a teammate does not add a per-person charge." },
    { heading: "What happens at a limit", body: "When a Free project reaches its monthly or daily span limit, Uncoil stops saving new data until the limit resets, and data already saved stays. The docs on plans and limits cover the details." },
    { heading: "Estimate your own bill", body: "Span volume depends on how many steps your agents take. Use the cost estimator with your own traffic to see which plan fits." },
  ],
  link: { href: "/pricing", label: "See the plans" },
  related: [
    { href: "/docs/plans-and-limits", label: "Plans and limits" },
    { href: "/tools/ai-cost-estimator", label: "AI cost estimator" },
  ],
};
