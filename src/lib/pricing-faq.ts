import { KEEP_DAYS, KEPT_RUN_LIMITS, PLAN_RETENTION_DAYS } from "@/lib/retention";
import { plans } from "@/lib/pricing-plans";
import { BACKUP_DAYS, TRACE_STORE_LOCATION } from "@/lib/data-locations";
import { AI_CHECK_LEVEL_PRICES, AI_CHECK_PACKS } from "@/lib/ai-check-packs";
import { FREE_AI_CHECKS_PER_DAY, INCLUDED_AI_CHECKS_PER_MONTH } from "@/lib/plan-limits";

type Entry = readonly [string, string];
type FaqCopy = { faqs: readonly Entry[]; foundingFaq: Entry };

const { free, pro, team } = PLAN_RETENTION_DAYS;

/** Retention answer, with day counts taken from the plan limits. */
export const retentionFaq: Entry = [
  "What happens to my traces after the history window?",
  `Traces older than your plan's history (${free} days on Free, ${pro} on Pro, ${team} on Team) are removed. A project can choose a shorter window, but never a longer one than its plan allows. To hold on to a run you care about, such as a failure you are still fixing, open it and press Keep run: it stays ${KEEP_DAYS} days on every plan (up to ${KEPT_RUN_LIMITS.free} runs on Free, ${KEPT_RUN_LIMITS.pro.toLocaleString("en-US")} on Pro, ${KEPT_RUN_LIMITS.team.toLocaleString("en-US")} on Team). See /docs/plans-and-limits for details.`,
];

/** Seat answer, with member counts taken from the plan data. */
export const seatsFaq: Entry = [
  "How many people can join a project?",
  `Every plan has a fixed price and a member limit, so you do not pay per person. ${plans
    .map((plan) => `${plan.name} includes ${plan.members} ${plan.members === "1" ? "member" : "members"}`)
    .join(", ")}.`,
];

const count = (value: number) => value.toLocaleString("en-US");

/** AI checks answer, with allowances and prices taken from the billing constants. */
export const aiChecksFaq: Entry = [
  "How do AI checks work, and can they surprise me with a bill?",
  `AI checks (AI judges and AI test grades) run on our model. Free includes ${FREE_AI_CHECKS_PER_DAY} a day, Pro ${count(INCLUDED_AI_CHECKS_PER_MONTH.pro)} a month and Team ${count(INCLUDED_AI_CHECKS_PER_MONTH.team)} a month. On Pro or Team you can add a monthly level: ${Object.entries(AI_CHECK_LEVEL_PRICES).map(([checks, cents]) => `${count(Number(checks))} more for $${cents / 100}`).join(", ")}. Anyone can buy one-time top-ups: ${AI_CHECK_PACKS.map((pack) => `${count(pack.checks)} for $${pack.priceCents / 100}`).join(", ")}, good for 12 months. Everything is paid up front and never billed after use: when it runs out, AI checks pause. With your own AI key, checks are unlimited and cost nothing from us. See /docs/evaluation.`,
];

/** Single source for the pricing questions shown on the page and in its FAQ structured data. */
export function pricingFaqEntries(copy: FaqCopy, founding: boolean) {
  const base = [...copy.faqs, seatsFaq, retentionFaq, aiChecksFaq];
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
  "Only spans: each step your agent sends. Scores, eval results, comments and alerts are not counted, so checking your runs never eats into your span limit. AI checks that run on our model have their own allowance, covered in the AI checks question.",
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

/** Where usage shows up: the project's Billing page reads this month's spans. */
export const usageFaq: Entry = [
  "Where can I see how many spans I have used?",
  "Open Billing in your project's dashboard. It shows the spans used this month against your plan's limit.",
];

/** The usage emails sent to Free projects (convex/usageNotices.ts). */
export const warnFaq: Entry = [
  "Will you tell me before I reach my limit?",
  "On Free, the project owner gets an email at 80% of the month's spans and another if new data pauses, each once a month. Every plan shows the running count on its Billing page.",
];

/** Counts are monthly; nothing carries over. */
export const rolloverFaq: Entry = [
  "Do unused spans carry over to next month?",
  "No. Counts start again at zero at the start of each UTC month.",
];

/** When the card is charged, from the 7-day trial in the checkout. */
export const chargedFaq: Entry = [
  "When am I charged?",
  "Paid plans start with 7 days free. Your card is charged when the trial ends, then every month or year from that day, depending on the billing you picked. Cancel during the trial and you pay nothing.",
];

/** Self-hosting is free under the MIT licence; you run the services yourself. */
export const selfHostFaq: Entry = [
  "Can I self-host Uncoil for free?",
  "Yes. The code is open under the MIT licence. You run its four services yourself (Convex, ClickHouse, Inngest and Redis) and pay for those, not for Uncoil. The steps are in /docs/self-hosting.",
];

/** Security, pointing to the page that lists each service. */
export const securityFaq: Entry = [
  "How do you keep my data safe?",
  "Emails, phone numbers, card numbers and API keys are scrubbed out before traces are stored, project keys are kept only as hashes, and you can turn off message capture in the SDK. Every service that touches your data is listed on /security.",
];

/** Questions the pricing page answers in its own sections (spans, setup, leaving), so its FAQ leaves them out. */
const ANSWERED_ON_PAGE = new Set(["What is a span?", "What can I send traces from?", "Can I change or cancel later?", "How many spans will I use?", "How many people can join a project?"]);

/** The questions the pricing page's FAQ shows, the same list its structured data describes. */
export function pricingPageFaqEntries(copy: FaqCopy, founding: boolean) {
  return [...pricingFaqEntries(copy, founding).filter(([q]) => !ANSWERED_ON_PAGE.has(q)), countsFaq, usageFaq, warnFaq, rolloverFaq, chargedFaq, billFaq, compareFaq, selfHostFaq, dataFaq, securityFaq];
}
