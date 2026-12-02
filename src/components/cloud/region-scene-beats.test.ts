import { describe, expect, it } from "vitest";
import { regionBeat, regionStones } from "./region-scene-beats";

describe("the region path", () => {
  it("puts the open region first and keeps every marker inside the scene, in order and apart", () => {
    for (const width of [120, 180, 260]) {
      const xs = regionStones(width, 5);
      xs.forEach((x, i) => {
        expect(x).toBeGreaterThan(0);
        expect(x + 11).toBeLessThan(width);
        if (i > 0) expect(x - xs[i - 1]).toBeGreaterThanOrEqual(14);
      });
    }
  });

  it("walks the robot in before the flag goes up, and shows the finished scene when motion is reduced", () => {
    expect(regionBeat(1, false)).toMatchObject({ walking: true, flag: 0 });
    expect(regionBeat(4, false)).toMatchObject({ walk: 1, flag: 1, walking: false });
    expect(regionBeat(0, true)).toEqual({ walk: 1, flag: 1, walking: false });
  });
});
