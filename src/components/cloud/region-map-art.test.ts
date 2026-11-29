import { describe, expect, it } from "vitest";
import { getAvailableRegions, UNCOIL_REGIONS } from "@/lib/regions";
import { PALE, Px, YELLOW } from "../marketing/home/pixels";
import { beaconCell, drawRegionMap, fitMap, launchBars } from "./region-map-art";
import { isLand, toMapCell } from "./world-mask";

describe("the region map", () => {
  it("puts every region's beacon on land", () => {
    for (const region of Object.values(UNCOIL_REGIONS)) {
      const c = toMapCell(region.lat, region.lon);
      expect(isLand(Math.floor(c.x), Math.floor(c.y)), region.id).toBe(true);
    }
  });

  it("lights only the beacons it is given", () => {
    const px = new Px(240, 90);
    const regions = getAvailableRegions();
    drawRegionMap(px, { beacons: regions, active: regions[0].id, seconds: 1 });
    const fit = fitMap(px.w, px.h);
    for (const region of Object.values(UNCOIL_REGIONS)) {
      const c = beaconCell(region, fit);
      const lit = px.buf[c.y * px.w + c.x] === YELLOW >>> 0 || px.buf[c.y * px.w + c.x] === PALE >>> 0;
      expect(lit, region.id).toBe(region.available);
    }
  });

  it("flies every pixel of the logo's bars to the region by the end of the loading screen", () => {
    const px = new Px(240, 90);
    const region = UNCOIL_REGIONS.eu;
    const bars = launchBars(px.w, px.h);
    const yellowAtBars = (connect: number) => {
      drawRegionMap(px, { beacons: [region], active: region.id, seconds: 0, connect });
      return bars.filter((b) => px.buf[b.y * px.w + b.x] === YELLOW >>> 0).length;
    };
    expect(yellowAtBars(0)).toBe(bars.length);
    expect(yellowAtBars(1)).toBe(0);
  });
});
