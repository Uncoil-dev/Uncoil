import { describe, expect, it } from "vitest";
import { awayShare, chartPosition, versionPins } from "./day-chart";

const H = 3_600_000;
const start = 1_700_000_000_000;

describe("day chart", () => {
  it("places a time across the 24 hours and drops times outside them", () => {
    expect(chartPosition(start, start)).toBe(0);
    expect(chartPosition(start + 12 * H, start)).toBe(0.5);
    expect(chartPosition(start - 1, start)).toBeNull();
    expect(chartPosition(start + 24 * H, start)).toBe(1);
    expect(chartPosition(start + 25 * H, start)).toBeNull();
  });

  it("shades the whole day for a visit older than the window and nothing without a visit", () => {
    expect(awayShare(start - 30 * H, start)).toBe(0);
    expect(awayShare(start + 18 * H, start)).toBe(0.75);
    expect(awayShare(null, start)).toBeNull();
  });

  it("pins only prompt changes that went out inside the window, never an agent's first version", () => {
    const v = (number: number, at: number) => ({ id: `v${number}`, number, startedAt: new Date(at).toISOString() });
    const pins = versionPins([{ agent: "support", totalVersions: 3, versions: [v(1, start + H), v(6, start - 5 * H), v(7, start + 20 * H)] }] as never, start, start + 24 * H);
    expect(pins).toEqual([{ at: start + 20 * H, label: "support v7" }]);
  });
});
