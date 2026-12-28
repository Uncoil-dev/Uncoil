import { describe, expect, it } from "vitest";
import { asksOnLoad, CONSENT_POSITION } from "./consent-banner";

describe("privacy banner", () => {
  it("asks on the public site only, never by itself on the cloud app", () => {
    expect(asksOnLoad("marketing")).toBe(true);
    expect(asksOnLoad(undefined)).toBe(true);
    expect(asksOnLoad("cloud")).toBe(false);
  });
});

describe("privacy banner position", () => {
  it("sits on the right on wide screens, clear of Start free and the sign-up form on the left", () => {
    const css = CONSENT_POSITION.split(" ");
    expect(css).toContain("md:right-5");
    expect(css).toContain("md:left-auto");
  });
});
