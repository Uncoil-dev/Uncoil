import { PLAN_RETENTION_DAYS } from "@/lib/retention";
import { plans } from "@/lib/pricing-plans";
import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";

type Entry = readonly [string, string];
type FaqCopy = { faqs: readonly Entry[]; foundingFaq: Entry };

const { free, pro, team } = PLAN_RETENTION_DAYS;

/** Retention answer, with day counts taken from the plan limits. */
export const retentionFaq: Entry = [
  "What happens to my traces after the history window?",
  `Traces older than your plan's history (${free} days on Free, ${pro} on Pro, ${team} on Team) are removed. A project can choose a shorter window, but never a longer one than its plan allows. See /docs/plans-and-limits for details.`,
];

/** Seat answer, with member counts taken from the plan data. */
export const seatsFaq: Entry = [
  "How many people can join a project?",
  `Every plan has a fixed price and a member limit, so you do not pay per person. ${plans
    .map((plan) => `${plan.name} includes ${plan.members} ${plan.members === "1" ? "member" : "members"}`)
    .join(", ")}.`,
];

/** Single source for the pricing questions shown on the page and in its FAQ structured data. */
export function pricingFaqEntries(copy: FaqCopy, founding: boolean) {
  const base = [...copy.faqs, seatsFaq, retentionFaq];
  return founding ? [...base, copy.foundingFaq] : base;
}

export function pricingFaqItems(copy: FaqCopy, founding: boolean) {
  return pricingFaqEntries(copy, founding).map(([q, a]) => ({ q, a }));
}

/** Where a span goes, matching the security page; the US queue is named on purpose. */
export const dataFaq: Entry = [
  "Where is my data kept?",
  `Emails, phone numbers, card numbers and API keys are scrubbed out in the EU before anything moves on. The queue that hands spans on runs in the US, so we don't claim everything stays in the EU. Traces are stored on a server we run ourselves${TRACE_STORE_LOCATION ? ` in ${TRACE_STORE_LOCATION}` : ""}, accounts are in Ireland, and backups stay in the EU for ${BACKUP_DAYS} days.`,
];

/** What the plan meter counts: only spans reach the limit check at ingest, so scores, evals and the rest stay free. */
export const countsFaq: Entry = [
  "What counts toward my limit?",
  "Only spans. Every step your agent sends, like a model call, a tool call or a search, is one span. Scores, feedback, evaluations, prompts and datasets never count. Each project has its own count, and it resets at the start of each UTC month.",
];

/** Where usage shows up; the 80% and paused emails go to Free projects only. */
export const usageFaq: Entry = [
  "How do I see how much I have used?",
  `Billing in your dashboard shows how many spans you have used this month. On Free, we email you at 80% of your ${plans[0].spans} spans and again if new data pauses, once each per month.`,
];

/** How other tools bill, in one line each; the bills themselves are in the page's comparison section. */
export const compareFaq: Entry = [
  "How does this compare to Langfuse, LangSmith and Helicone?",
  "Each counts something different. Langfuse bills units: every trace, observation, score and topic result is one. LangSmith bills traces and charges per seat. Helicone bills requests. Uncoil bills spans on a flat plan. The section above shows the bill on each for the same traffic.",
];

/** Discounts, matching the startups page. */
export const discountsFaq: Entry = [
  "Do you have discounts for startups, students or open source?",
  "Yes. Companies under two years old get 50% off their first year. Students, teachers and researchers get Pro free, and so do public open-source projects. Apply on /startups.",
];

/** When the card is charged; usage is never billed. */
export const chargedFaq: Entry = [
  "When am I charged?",
  "Pro and Team start with 7 days free. After that your card is charged at the start of each month, or once a year on annual. You are never charged for usage.",
];

/** Questions the pricing page adds after the shared list, in reading order (what counts goes first, before it). */
export const PAGE_ONLY_FAQS: readonly Entry[] = [usageFaq, compareFaq, discountsFaq, chargedFaq, dataFaq];

/** Questions the pricing page answers in its own sections (spans, setup, leaving), so its FAQ leaves them out. */
const ANSWERED_ON_PAGE = new Set(["What is a span?", "What can I send traces from?", "Can I change or cancel later?", "How many spans will I use?", "How many people can join a project?"]);

/** The questions the pricing page's FAQ shows, the same list its structured data describes. */
export function pricingPageFaqEntries(copy: FaqCopy, founding: boolean) {
  return [countsFaq, ...pricingFaqEntries(copy, founding).filter(([q]) => !ANSWERED_ON_PAGE.has(q)), ...PAGE_ONLY_FAQS];
}
