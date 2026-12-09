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

/** What counts toward the monthly limit: spans only. Scores and eval results are kept in their own tables. */
export const countsFaq: Entry = [
  "What counts toward my monthly spans?",
  "Only spans: each step your agent sends. Scores, eval results, comments and alerts are not counted, so checking your runs never eats into your plan.",
];

/** Ways to use fewer spans, all built into the SDKs. */
export const billFaq: Entry = [
  "How do I keep my bill down?",
  "Send fewer spans: set a sample rate in the SDK to keep a share of runs, every step of a kept run stays together, and failed steps are kept anyway. Free stops at its limit instead of billing you, and paid plans never charge for going over. Startups, students and open source projects pay less, see /startups. You can also self-host for free, see /docs/self-hosting.",
];

/** Points visitors to the side-by-side pages instead of making claims about other tools here. */
export const compareFaq: Entry = [
  "How does Uncoil compare to Langfuse or LangSmith?",
  "Uncoil is a flat price per project with no charge per seat or per unit, and it stops instead of billing you for overage. Our side-by-side pages go through features and prices: /compare/langfuse and /compare/langsmith.",
];

/** Questions the pricing page answers in its own sections (spans, setup, leaving), so its FAQ leaves them out. */
const ANSWERED_ON_PAGE = new Set(["What is a span?", "What can I send traces from?", "Can I change or cancel later?", "How many spans will I use?", "How many people can join a project?"]);

/** The questions the pricing page's FAQ shows, the same list its structured data describes. */
export function pricingPageFaqEntries(copy: FaqCopy, founding: boolean) {
  return [...pricingFaqEntries(copy, founding).filter(([q]) => !ANSWERED_ON_PAGE.has(q)), countsFaq, billFaq, compareFaq, dataFaq];
}
