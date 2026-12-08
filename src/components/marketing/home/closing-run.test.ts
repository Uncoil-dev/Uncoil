import { describe, expect, it } from "vitest";
import { FOUND, beatMs, clockAt } from "./closing-run";

describe("closing run", () => {
  it("ticks the clock while recording and stops at 2:01 when the cause is found", () => {
    expect(clockAt(0)).toBe("02:00:00");
    expect(clockAt(6)).toBe("02:00:48");
    expect(clockAt(8)).toBe("02:00:58");
    expect(clockAt(FOUND)).toBe("02:01:00");
  });

  it("plays the whole scene in under five seconds", () => {
    let total = 0;
    for (let p = 0; p < FOUND; p++) total += beatMs(p);
    expect(total).toBeLessThan(5000);
  });
});
