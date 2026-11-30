import { PLAN_RETENTION_DAYS } from "@/lib/retention";

type Entry = readonly [string, string];
type FaqCopy = { faqs: readonly Entry[]; foundingFaq: Entry };

const { free, pro, team } = PLAN_RETENTION_DAYS;

/** Retention answer, with day counts taken from the plan limits. */
export const retentionFaq: Entry = [
  "What happens to my traces after the history window?",
  `Traces older than your plan's history (${free} days on Free, ${pro} on Pro, ${team} on Team) are removed. A project can choose a shorter window, but never a longer one than its plan allows. See /docs/plans-and-limits for details.`,
];

/** Single source for the pricing questions shown on the page and in its FAQ structured data. */
export function pricingFaqEntries(copy: FaqCopy, founding: boolean) {
  const base = [...copy.faqs, retentionFaq];
  return founding ? [...base, copy.foundingFaq] : base;
}

export function pricingFaqItems(copy: FaqCopy, founding: boolean) {
  return pricingFaqEntries(copy, founding).map(([q, a]) => ({ q, a }));
}
