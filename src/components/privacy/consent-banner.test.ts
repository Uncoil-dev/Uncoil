import { describe, expect, it } from "vitest";
import { asksOnLoad, bannerSide } from "./consent-banner";

describe("privacy banner", () => {
  it("asks on the public site only, never by itself on the cloud app", () => {
    expect(asksOnLoad("marketing")).toBe(true);
    expect(asksOnLoad(undefined)).toBe(true);
    expect(asksOnLoad("cloud")).toBe(false);
  });
});

describe("privacy banner position", () => {
  it("sits on the right on sign-in and sign-up pages, clear of the form", () => {
    expect(bannerSide("/sign-up")).toBe("right");
    expect(bannerSide("/sign-in")).toBe("right");
    expect(bannerSide("/forgot-password")).toBe("right");
    expect(bannerSide("/reset-password/abc")).toBe("right");
  });

  it("stays on the left elsewhere", () => {
    expect(bannerSide("/")).toBe("left");
    expect(bannerSide("/pricing")).toBe("left");
    expect(bannerSide("/sign-upgrade")).toBe("left");
  });
});
