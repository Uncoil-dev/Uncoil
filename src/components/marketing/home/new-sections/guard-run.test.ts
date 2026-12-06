import { describe, expect, it } from "vitest";
import { CAP, STEPS, guardStop } from "./guard-run";

describe("Spend Guard example run", () => {
  it("lets every shown step run under the cap and refuses the next model call", () => {
    const stop = guardStop(STEPS, CAP);
    expect(stop).not.toBeNull();
    expect(stop!.step).toBe(STEPS.length + 1);
    expect(stop!.spent).toBeLessThanOrEqual(CAP);
    expect(stop!.spent + stop!.reserve).toBeGreaterThan(CAP);
  });

  it("refuses earlier when the cap is lower", () => {
    expect(guardStop(STEPS, 1)!.step).toBeLessThan(STEPS.length);
  });
});
