import { afterEach, describe, expect, it, vi } from "vitest";
import { centeredScrollTop, STEP_ROW_PX, stepRowPx, stepWindow, WINDOW_FROM } from "./step-window";

describe("step window", () => {
  it("draws every row of a short trace", () => {
    expect(stepWindow(5_000, 600, WINDOW_FROM)).toEqual({ start: 0, end: WINDOW_FROM, before: 0, after: 0 });
  });

  it("draws only the rows near the view of a long trace and keeps the full scroll height", () => {
    const count = 5_000;
    const top = stepWindow(0, 600, count);
    expect(top.start).toBe(0);
    expect(top.end).toBeLessThan(40);
    const middle = stepWindow(2_000 * STEP_ROW_PX, 600, count);
    expect(middle.start).toBeLessThanOrEqual(2_000);
    expect(middle.end).toBeGreaterThanOrEqual(2_000 + Math.ceil(600 / STEP_ROW_PX));
    expect(middle.before + (middle.end - middle.start) * STEP_ROW_PX + middle.after).toBe(count * STEP_ROW_PX);
    const bottom = stepWindow(count * STEP_ROW_PX, 600, count);
    expect(bottom.end).toBe(count);
    expect(bottom.after).toBe(0);
  });

  it("always draws at least one row, even past the end after a filter shrinks the list", () => {
    const window = stepWindow(1_000_000, 600, 200);
    expect(window.end - window.start).toBeGreaterThan(0);
    expect(window.end).toBe(200);
  });

  it("scrolls a step to the middle of the view", () => {
    expect(centeredScrollTop(0, 600)).toBe(0);
    expect(centeredScrollTop(1_000, 600)).toBe(4 + 1_000 * STEP_ROW_PX + STEP_ROW_PX / 2 - 300);
  });

  describe("row height", () => {
    afterEach(() => vi.unstubAllGlobals());
    const box = (rowHeight: number) => ({ querySelector: () => ({ getBoundingClientRect: () => ({ height: rowHeight }) }) }) as unknown as HTMLElement;

    it("follows the row on screen where the dashboard uses smaller sizes, so a long run scrolls to the right step", () => {
      vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "2.75rem" }));
      expect(stepRowPx(box(44))).toBe(44);
      expect(stepRowPx(box(55))).toBe(55);
    });

    it("keeps the normal height on phones", () => {
      vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
      expect(stepRowPx(box(60))).toBe(STEP_ROW_PX);
    });
  });
});
