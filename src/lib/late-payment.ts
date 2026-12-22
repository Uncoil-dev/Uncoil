import { PAST_DUE_GRACE_DAYS } from "./past-due-grace.ts";
import { planById } from "./pricing-plans.ts";
import { PLAN_RETENTION_DAYS } from "./retention.ts";

/** The plan fields of an account that say whether its last payment failed. */
export type PaymentState = { status?: string | null; planTier?: string | null; pastDueSince?: number | null };

export type LatePayment = {
  /** "Pro" or "Team". Null when it is not known any more: an unpaid subscription is stored as Free. */
  plan: string | null;
  /** When the account moves to Free (epoch ms). Null when it already has. */
  freeAt: number | null;
};

/** What to tell the person who pays while a payment is open. Null when nothing is owed, so every notice goes away once a payment works. */
export function latePayment(state: PaymentState | null | undefined, now: number): LatePayment | null {
  if (state?.status !== "past_due" && state?.status !== "unpaid") return null;
  const plan = state.planTier === "pro" || state.planTier === "team" ? planById(state.planTier).name : null;
  if (state.status === "unpaid") return { plan, freeAt: null };
  // The clock starts when the first failure is saved, so a missing start means it is starting now.
  const freeAt = (state.pastDueSince ?? now) + PAST_DUE_GRACE_DAYS * 86_400_000;
  return { plan, freeAt: freeAt > now ? freeAt : null };
}

/** "December 29, 2026", in UTC like the other billing dates. */
export function freeDay(freeAt: number) {
  return new Date(freeAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Days that runs past the Free history are still kept once the plan no longer counts. */
const HELD_HISTORY_DAYS = 30;

/** What the move to Free means for old runs, without the full stop so the email can add to it. */
export function oldRunsDeleted() {
  return `Runs older than ${PLAN_RETENTION_DAYS.free} days are deleted ${HELD_HISTORY_DAYS} days after that`;
}

/** The two sentences the dashboard notice shows, and the email builds on. */
export function latePaymentText(late: LatePayment) {
  const failed = late.plan ? `Your last payment for ${late.plan} failed.` : "Your last payment failed.";
  if (late.freeAt === null) return { failed, next: `Your account is on Free now. Pay the open invoice to get ${late.plan ?? "your plan"} back.` };
  return { failed, next: `On ${freeDay(late.freeAt)} your account moves to Free. ${oldRunsDeleted()}.` };
}
