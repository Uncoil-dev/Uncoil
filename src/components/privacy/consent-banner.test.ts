import { describe, expect, it } from "vitest";
import { asksOnLoad } from "./consent-banner";

describe("privacy banner", () => {
  it("asks on the public site only, never by itself on the cloud app", () => {
    expect(asksOnLoad("marketing")).toBe(true);
    expect(asksOnLoad(undefined)).toBe(true);
    expect(asksOnLoad("cloud")).toBe(false);
  });
});
