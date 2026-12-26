import { describe, expect, it } from "vitest";
import { latePayment, latePaymentText } from "./late-payment";
import { effectivePlanTier } from "./past-due-grace";

const DAY = 86_400_000;
const failedAt = Date.UTC(2026, 11, 22, 10);

describe("latePayment", () => {
  it("says nothing while no payment is open", () => {
    for (const status of ["active", "trialing", "canceled", "incomplete", undefined, null]) expect(latePayment({ status, planTier: "pro" }, failedAt)).toBeNull();
    expect(latePayment(null, failedAt)).toBeNull();
  });

  it("names the plan and the day it ends, and what is lost then", () => {
    const late = latePayment({ status: "past_due", planTier: "pro", pastDueSince: failedAt }, failedAt + DAY)!;
    expect(latePaymentText(late)).toEqual({
      failed: "Your last payment for Pro failed.",
      next: "On December 29, 2026 your account moves to Free. Runs older than 30 days are deleted 30 days later, except the ones you kept.",
    });
  });

  it("changes its words at the same moment the limits drop to Free", () => {
    for (const now of [failedAt + 7 * DAY - 1, failedAt + 7 * DAY]) {
      const dropped = latePayment({ status: "past_due", planTier: "team", pastDueSince: failedAt }, now)!.freeAt === null;
      expect(dropped).toBe(effectivePlanTier("team", failedAt, now) === "free");
    }
    const after = latePaymentText(latePayment({ status: "past_due", planTier: "team", pastDueSince: failedAt }, failedAt + 8 * DAY)!);
    expect(after.next).toBe("Your account is on Free now. Pay the open invoice to get Team back.");
  });

  it("covers a subscription Stripe marked unpaid, whose plan is stored as Free", () => {
    expect(latePaymentText(latePayment({ status: "unpaid", planTier: "free" }, failedAt)!)).toEqual({
      failed: "Your last payment failed.",
      next: "Your account is on Free now. Pay the open invoice to get your plan back.",
    });
  });
});
