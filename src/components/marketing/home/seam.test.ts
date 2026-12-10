import { describe, expect, it } from "vitest";
import { SEAM_COLS, SEAM_ROWS, blinds, dissolveCells, drips, stairs } from "./seam";

const total = (p: number) => drips(p, 3).reduce((n, d) => n + d.len, 0);

describe("melting seam", () => {
  it("is a straight edge at rest and melts further as you scroll", () => {
    expect(total(0)).toBe(0);
    expect(total(0.5)).toBeLessThan(total(1));
    expect(drips(-1, 3)).toEqual(drips(0, 3));
  });

  it("is deterministic and stays inside the band", () => {
    expect(drips(0.7, 5)).toEqual(drips(0.7, 5));
    const all = drips(1, 5);
    expect(drips(0.6, 5).some((d) => d.drop !== null)).toBe(true);
    expect(all).toHaveLength(SEAM_COLS);
    expect(all.every((d) => d.len >= 0 && d.len < SEAM_ROWS - 1 && (d.drop === null || (d.drop > d.len && d.drop < SEAM_ROWS - 1)))).toBe(true);
    expect(all.some((d) => d.drop !== null)).toBe(true);
  });
});

describe("stairs seam", () => {
  it("climbs to the right and grows with the scroll", () => {
    const full = stairs(1);
    expect(full.every((h, i) => i === 0 || h >= full[i - 1])).toBe(true);
    expect(full[full.length - 1]).toBe(SEAM_ROWS - 1);
    expect(stairs(0).every((h) => h === 1)).toBe(true);
  });
});

describe("scan seam", () => {
  it("keeps the bottom row full and thickens every bar as it closes", () => {
    const open = blinds(0);
    const shut = blinds(1);
    expect(open).toHaveLength(SEAM_ROWS);
    expect(open[SEAM_ROWS - 1]).toBe(1);
    expect(open[0]).toBe(0);
    open.forEach((f, r) => expect(shut[r]).toBeGreaterThanOrEqual(f));
    // Bars thin out going up.
    for (let r = 1; r < SEAM_ROWS; r++) expect(shut[r]).toBeGreaterThanOrEqual(shut[r - 1]);
  });
});

describe("dissolve seam", () => {
  it("keeps the bottom row solid and only adds cells as it grows", () => {
    const low = dissolveCells(0.2);
    const high = dissolveCells(0.9);
    expect(low).toHaveLength(SEAM_ROWS);
    expect(low[SEAM_ROWS - 1].every(Boolean)).toBe(true);
    low.forEach((row, r) => row.forEach((on, c) => on && expect(high[r][c]).toBe(true)));
    const count = (g: boolean[][]) => g.flat().filter(Boolean).length;
    expect(count(high)).toBeGreaterThan(count(low));
  });
});
