import { KEEP_DAYS, KEPT_RUN_LIMITS, PLAN_RETENTION_DAYS } from "@/lib/retention";
import { plans } from "@/lib/pricing-plans";
import { AI_CHECKS_ON_SALE, AI_CHECK_LEVEL_PRICES, AI_CHECK_PACKS } from "@/lib/ai-check-packs";
import { BOUGHT_CHECK_MAX_USD, UNANSWERED_CHECKS_PER_DAY, AI_BUDGET_USD_PER_MONTH, AI_ACCOUNT_USD_PER_MONTH, FREE_AI_CHECKS_PER_DAY, INCLUDED_AI_CHECKS_PER_MONTH } from "@/lib/plan-limits";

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
  `${AI_CHECKS_ON_SALE ? "AI checks run on our model: AI judges, AI test grades and AI explanations, such as asking the Assistant about a run." : "AI checks run on our model. Today that covers AI explanations, such as asking the Assistant about a run. AI judges and AI test grades are paused there right now, and work with your own AI key."} It is off until an owner or admin turns it on for a project. Each project has its own. Free includes up to ${FREE_AI_CHECKS_PER_DAY} a day, Pro up to ${count(INCLUDED_AI_CHECKS_PER_MONTH.pro)} a month and Team up to ${count(INCLUDED_AI_CHECKS_PER_MONTH.team)} a month. ${AI_CHECKS_ON_SALE ? `On Free, test sets on costlier models or with very long rows can stop sooner. On Pro or Team you can add a monthly level: ${Object.entries(AI_CHECK_LEVEL_PRICES).map(([checks, cents]) => `${count(Number(checks))} more for $${cents / 100}`).join(", ")}. Anyone can buy one-time top-ups: ${AI_CHECK_PACKS.map((pack) => `${count(pack.checks)} for $${pack.priceCents / 100}`).join(", ")}, good for 12 months. Everything is paid up front.` : "Extra AI checks aren't for sale right now."} Nothing is billed after use: when your checks run out, AI checks pause. All AI on our model shares one budget of $${AI_BUDGET_USD_PER_MONTH} a month, and one account can use up to $${AI_ACCOUNT_USD_PER_MONTH} of it, on any plan. If either runs out, it pauses until the 1st and uses none of your checks. ${AI_CHECKS_ON_SALE ? `Neither stops the checks of a project with a monthly level or top-ups left, unless a single check could cost more than $${BOUGHT_CHECK_MAX_USD}. ` : ""}A call to our AI that gives no answer doesn't use a check, up to ${UNANSWERED_CHECKS_PER_DAY} such calls a day. With your own AI key, checks are unlimited and cost nothing from us. See /docs/evaluation.`,
];

/** Single source for the pricing questions shown on the page and in its FAQ structured data. */
export function pricingFaqEntries(copy: FaqCopy, founding: boolean) {
  const base = [...copy.faqs, seatsFaq, retentionFaq, aiChecksFaq];
  return founding ? [...base, copy.foundingFaq] : base;
}

export function pricingFaqItems(copy: FaqCopy, founding: boolean) {
  return pricingFaqEntries(copy, founding).map(([q, a]) => ({ q, a }));
}

/** Questions the pricing page answers in its own sections (what counts, the calculator, the plan table, AI checks), so its FAQ leaves them out. */
const ANSWERED_ON_PAGE = new Set(["What is a span?", "How many spans will I use?", "What happens when I reach my limit?", "How many people can join a project?", aiChecksFaq[0]]);

/** The questions the pricing page's FAQ shows, the same list its structured data describes. */
export function pricingPageFaqEntries(copy: FaqCopy, founding: boolean) {
  return pricingFaqEntries(copy, founding).filter(([q]) => !ANSWERED_ON_PAGE.has(q));
}
