import { formatPrice, plans } from "@/lib/pricing-plans";
import type { Answer } from "../types";

export const noPerSeatPricing: Answer = {
  slug: "ai-agent-observability-without-per-seat-pricing",
  updated: "2026-11-29",
  question: "Is there AI agent observability without per-seat pricing?",
  title: "Agent observability without per-seat pricing",
  answer:
    "Yes. Uncoil charges one flat monthly price per plan, not per person. Each plan includes a set number of members, so adding a teammate does not change the bill until you outgrow the plan.",
  table: {
    caption: "Members included in each plan",
    columns: ["Plan", "Price a month", "Members included", "Spans a month"],
    rows: plans.map((plan) => [plan.name, formatPrice(plan.monthly), plan.members, plan.spans]),
  },
  points: [
    { heading: "What you pay for", body: "The bill follows spans, the steps your agents record. Members are included up to the number in the plan, with no charge per person." },
    { heading: "Solo builders", body: "The Free plan covers one person on a real agent. Pro adds alerts and room for a small team." },
    { heading: "Check the numbers", body: "Seat prices add up before any trace arrives. Compare tools with your own team size and traffic, not a single headline price." },
  ],
  link: { href: "/pricing", label: "See the plans" },
  related: [
    { href: "/tools/ai-observability-cost-calculator", label: "Tracing bill calculator" },
    { href: "/compare", label: "Compare tools" },
    { href: "/docs/plans-and-limits", label: "Plans and limits" },
  ],
};
