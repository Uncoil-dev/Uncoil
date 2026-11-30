import { describe, expect, it } from "vitest";
import { leadInputError, leadSubmitErrorMessage, looksLikeEmail } from "./lead-input";

describe("leadInputError", () => {
  it("accepts a contact request and a newsletter signup", () => {
    expect(leadInputError({ email: "ada@example.com", message: "Hi" })).toBeNull();
    expect(leadInputError({ email: "ada@example.com", intent: "newsletter", marketingConsent: true })).toBeNull();
  });

  it("asks for a valid email address", () => {
    expect(leadInputError({ email: "ada@", message: "Hi" })).toBe("Enter a valid email address");
    expect(leadInputError({ message: "Hi" })).toBe("Enter a valid email address");
    for (const email of ["ada@example", "@example.com", "ada@.com", "ada@example.", "ada lovelace@example.com", "ada@b@example.com"]) {
      expect(leadInputError({ email, message: "Hi" }), email).toBe("Enter a valid email address");
    }
    expect(leadInputError({ email: "ada@mail.example.com", message: "Hi" })).toBeNull();
  });

  it("rejects a long run of repeated @ signs quickly", () => {
    const started = performance.now();
    expect(leadInputError({ email: "!@".repeat(100), message: "Hi" })).toBe("Enter a valid email address");
    expect(leadInputError({ email: "!@".repeat(8000), message: "Hi" })).toBe("Email is too long (200 characters max)");
    expect(looksLikeEmail("!@".repeat(50_000) + ".com")).toBe(false);
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("asks for a message when there is no message or intent", () => {
    expect(leadInputError({ email: "ada@example.com", message: "   " })).toBe("Add a message");
  });

  it("asks for a message on a contact request even though the intent is set", () => {
    expect(leadInputError({ email: "ada@example.com", intent: "contact", message: "  \n " })).toBe("Add a message");
    expect(leadInputError({ email: "ada@example.com", intent: "contact", message: "Hi" })).toBeNull();
  });

  it("names the field that is too long", () => {
    expect(leadInputError({ email: "ada@example.com", message: "Hi", useCase: "x".repeat(501) })).toBe(
      "Use case is too long (500 characters max)",
    );
    expect(leadInputError({ email: "ada@example.com", message: "m".repeat(4001) })).toBe(
      "Message is too long (4000 characters max)",
    );
  });

  it("rejects fields that are not text", () => {
    expect(leadInputError({ email: "ada@example.com", message: ["Hi"] })).toBe("Invalid request");
  });
});

describe("leadSubmitErrorMessage", () => {
  it("shows the server's reason for a rejected or throttled request", () => {
    expect(leadSubmitErrorMessage(422, { error: "Enter a valid email address" })).toBe("Enter a valid email address");
    expect(leadSubmitErrorMessage(429, { error: "Please try again later" })).toBe("Please try again later");
  });

  it("falls back to a retry prompt for server failures and unreadable replies", () => {
    const generic = "We couldn’t send that. Please try again.";
    expect(leadSubmitErrorMessage(503, { error: "Unable to submit" })).toBe(generic);
    expect(leadSubmitErrorMessage(422, { error: "Invalid request" })).toBe(generic);
    expect(leadSubmitErrorMessage(422, null)).toBe(generic);
    expect(leadSubmitErrorMessage(0, null)).toBe(generic);
  });
});
