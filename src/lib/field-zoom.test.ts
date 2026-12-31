import { describe, expect, it } from "vitest";
import { isAppleTouch, viewportContent } from "./field-zoom";

describe("isAppleTouch", () => {
  it("matches iPhones and iPads, and leaves Macs and Android alone", () => {
    expect(isAppleTouch("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)", 5)).toBe(true);
    expect(isAppleTouch("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isAppleTouch("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isAppleTouch("Mozilla/5.0 (Linux; Android 16; Pixel 10)", 5)).toBe(false);
  });
});

describe("viewportContent", () => {
  it("adds the limit once and takes it off again", () => {
    const shipped = "width=device-width, initial-scale=1";
    const limited = viewportContent(viewportContent(shipped, true), true);
    expect(limited).toBe(`${shipped}, maximum-scale=1`);
    expect(viewportContent(limited, false)).toBe(shipped);
  });
});
