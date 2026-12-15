import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { cleanError } from "./settings-kit";

describe("cleanError", () => {
  it("shows the server's own message for a refusal instead of the generic fallback", () => {
    const refusal = new ConvexError({ code: "plan", message: "Company sign-in comes with the Team plan. Upgrade to turn it on." });
    expect(cleanError(refusal, "Could not save. Try again.")).toBe("Company sign-in comes with the Team plan. Upgrade to turn it on.");
    expect(cleanError(new ConvexError("Plan limit reached"), "Could not save.")).toBe("Plan limit reached");
  });

  it("falls back when a refusal has no message or the error is a raw server failure", () => {
    expect(cleanError(new ConvexError({ code: "x" }), "Could not save.")).toBe("Could not save.");
    expect(cleanError(new Error("[CONVEX M(samlSso:setSaml)] Server Error"), "Could not save.")).toBe("Could not save.");
  });
});
