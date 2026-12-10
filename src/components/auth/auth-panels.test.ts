import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_PANELS } from "./auth-panels";

describe("auth page panels", () => {
  it("frames only parts of the screen that the cut actually shows", () => {
    for (const panel of Object.values(AUTH_PANELS)) {
      const { crop, w, h, src } = panel.picture;
      expect(existsSync(join(process.cwd(), "public", src))).toBe(true);
      expect(crop.x + crop.w).toBeLessThanOrEqual(w);
      expect(crop.y + crop.h).toBeLessThanOrEqual(h);
      if (panel.notes.length) expect(panel.rest).toBeLessThan(panel.notes.length);
      for (const { mark } of panel.notes) {
        expect(mark.x).toBeGreaterThanOrEqual(crop.x);
        expect(mark.y).toBeGreaterThanOrEqual(crop.y);
        expect(mark.x + mark.w).toBeLessThanOrEqual(crop.x + crop.w);
        expect(mark.y + mark.h).toBeLessThanOrEqual(crop.y + crop.h);
      }
    }
  });
});
