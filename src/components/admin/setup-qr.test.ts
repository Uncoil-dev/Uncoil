import { describe, expect, it } from "vitest";
import { qrPath } from "./setup-qr";

describe("qrPath", () => {
  it("draws a square code whose dark cells are all inside the grid", () => {
    const { path, size } = qrPath("otpauth://totp/Uncoil:admin?secret=JBSWY3DPEHPK3PXP&issuer=Uncoil");
    expect(size).toBeGreaterThanOrEqual(21);
    const runs = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1/g)].map((m) => m.slice(1).map(Number));
    expect(runs.length).toBeGreaterThan(20);
    for (const [x, y, w] of runs) {
      expect(x + w).toBeLessThanOrEqual(size);
      expect(y).toBeLessThan(size);
    }
  });

  it("gives different codes for different keys", () => {
    expect(qrPath("otpauth://a").path).not.toBe(qrPath("otpauth://b").path);
  });
});
