import { describe, expect, it } from "vitest";
import { tweenCount } from "./count-tween";

describe("tweenCount", () => {
  it("climbs in whole steps from the old count to the new one and stops there", () => {
    const steps = [0, 5_000, 10_000, 20_000, 29_999, 30_000, 45_000].map((ms) => tweenCount(1_000, 1_600, ms, 30_000));
    expect(steps[0]).toBe(1_000);
    expect(steps.every(Number.isInteger)).toBe(true);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1]);
    expect(steps[2]).toBeGreaterThan(1_300); // eases out: more than halfway after a third of the time
    expect(steps.at(-2)).toBe(1_600);
    expect(Math.max(...steps)).toBe(1_600);
  });

  it("jumps straight to the new count when it went down or there is no time to climb", () => {
    expect(tweenCount(1_600, 0, 1_000, 30_000)).toBe(0); // a new month starts from zero
    expect(tweenCount(10, 20, 0, 0)).toBe(20);
  });
});
