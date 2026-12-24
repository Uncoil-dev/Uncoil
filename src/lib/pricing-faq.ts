import { KEEP_DAYS, KEPT_RUN_LIMITS, PLAN_RETENTION_DAYS } from "@/lib/retention";
import { plans } from "@/lib/pricing-plans";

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

/** AI checks answer. Uncoil's own model isn't running, so it promises no included checks and names no price. */
export const aiChecksFaq: Entry = [
  "How do AI checks work, and can they surprise me with a bill?",
  "Code checks run on every plan at no cost. AI checks (AI judges and AI test grades) need your own AI key right now: add it in Project settings. Your AI provider bills you for those calls and Uncoil adds nothing. AI checks on Uncoil's own model aren't available right now, so we don't sell them. See /docs/evaluation.",
];

/** Single source for the pricing questions shown on the page and in its FAQ structured data. */
export function pricingFaqEntries(copy: FaqCopy, founding: boolean) {
  const base = [...copy.faqs, seatsFaq, retentionFaq, aiChecksFaq];
  return founding ? [...base, copy.foundingFaq] : base;
}

export function pricingFaqItems(copy: FaqCopy, founding: boolean) {
  return pricingFaqEntries(copy, founding).map(([q, a]) => ({ q, a }));
}

/** Questions the pricing page answers in its own sections (what counts, the calculator, the plan table), so its FAQ leaves them out. */
const ANSWERED_ON_PAGE = new Set(["What is a span?", "How many spans will I use?", "What happens when I reach my limit?", "How many people can join a project?"]);

/** The questions the pricing page's FAQ shows, the same list its structured data describes. */
export function pricingPageFaqEntries(copy: FaqCopy, founding: boolean) {
  return pricingFaqEntries(copy, founding).filter(([q]) => !ANSWERED_ON_PAGE.has(q));
}
