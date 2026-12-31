import { describe, expect, it } from "vitest";
import { GENERIC_AUTH_ERROR, friendlyAuthError } from "./auth-errors";

describe("friendlyAuthError", () => {
  it("names the fix for known sign-in and sign-up codes", () => {
    expect(friendlyAuthError({ code: "USER_ALREADY_EXISTS", message: "User already exists" })).toMatch(/Sign in instead/);
    expect(friendlyAuthError({ code: "INVALID_EMAIL_OR_PASSWORD", status: 401 })).toMatch(/do not match/);
    expect(friendlyAuthError({ code: "EMAIL_NOT_VERIFIED", status: 403 })).toMatch(/Confirm your email/);
  });

  it("asks people to wait when they are rate limited", () => {
    expect(friendlyAuthError({ status: 429, message: "Too many requests. Please try again later." })).toMatch(/Wait a minute/);
  });

  it("never shows a raw Convex server error", () => {
    const raw = "[CONVEX M(projects:createProject)] [Request ID: 4da18f2] Server Error\nUncaught ConvexError: x\n    at handler (../convex/projects.ts:428:11)";
    expect(friendlyAuthError(new Error(raw))).toBe(GENERIC_AUTH_ERROR);
    expect(friendlyAuthError({ message: "SOME_INTERNAL_CODE" })).toBe(GENERIC_AUTH_ERROR);
    // A hosting provider's notice. A person signing in would take it for their own Uncoil plan.
    expect(friendlyAuthError({ message: "You have exceeded the free plan limits, so your deployments have been disabled. Please upgrade to a Pro plan." })).toBe(GENERIC_AUTH_ERROR);
  });

  it("explains a dropped connection and keeps plain messages it does not know", () => {
    expect(friendlyAuthError(new TypeError("Failed to fetch"))).toMatch(/connection/);
    expect(friendlyAuthError({ message: "Bot check failed. Reload the page." })).toBe("Bot check failed. Reload the page.");
    expect(friendlyAuthError(null, "Sign-in failed.")).toBe("Sign-in failed.");
  });
});
