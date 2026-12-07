import { describe, expect, it } from "vitest";
import { planForSpans } from "@/lib/pricing-plans";
import { firedHours, monthlySpans } from "./logic";

describe("homepage section arithmetic", () => {
  it("counts only the hours strictly above an alert threshold", () => {
    expect(firedHours([1, 5, 6, 12], 5)).toBe(2);
    expect(firedHours([1, 5], 5)).toBe(0);
  });

  it("turns runs a day and steps per run into the plan that holds them", () => {
    expect(planForSpans(monthlySpans(40, 8))?.id).toBe("free"); // 9,600
    expect(planForSpans(monthlySpans(251, 8))?.id).toBe("pro"); // 60,240
    expect(planForSpans(monthlySpans(20_000, 40))).toBeNull(); // beyond Team
  });
});
