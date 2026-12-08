import { describe, expect, it } from "vitest";
import { effectivePlanTier, projectPlanTier, nextPastDueSince, PAST_DUE_GRACE_DAYS } from "./past-due-grace";

const DAY = 24 * 60 * 60 * 1000;

describe("past due grace", () => {
  it("keeps the paid plan during the grace period and drops to free after it", () => {
    const since = 1_000_000;
    expect(effectivePlanTier("pro", since, since + (PAST_DUE_GRACE_DAYS - 1) * DAY)).toBe("pro");
    expect(effectivePlanTier("team", since, since + PAST_DUE_GRACE_DAYS * DAY)).toBe("free");
  });

  it("leaves projects that are not past due alone", () => {
    expect(effectivePlanTier("pro", undefined, 9e12)).toBe("pro");
    expect(effectivePlanTier(undefined, 1, 9e12)).toBe("free");
  });

  it("starts the clock once and clears it when payment recovers", () => {
    expect(nextPastDueSince("past_due", undefined, 500)).toBe(500);
    expect(nextPastDueSince("past_due", 100, 500)).toBe(100);
    expect(nextPastDueSince("active", 100, 500)).toBeUndefined();
  });

  it("reads the plan of a whole project row", () => {
    const row = { planTier: "pro" as const, pastDueSince: 0 };
    expect(projectPlanTier(row, DAY)).toBe("pro");
    expect(projectPlanTier(row, PAST_DUE_GRACE_DAYS * DAY)).toBe("free");
    expect(projectPlanTier({}, 0)).toBe("free");
  });
});
