import { describe, expect, it } from "vitest";
import { askedAgainCount } from "./user-profile";

describe("askedAgainCount", () => {
  it("counts repeated and reworded asks, not new questions", () => {
    expect(askedAgainCount(["where is my order number 123", "where is my order number 123", "what is your refund policy for gifts", "ok"])).toBe(1);
    expect(askedAgainCount(["where is my order 123", "what are your opening hours today"])).toBe(0);
  });
});
