import { describe, expect, it } from "vitest";
import { GROUP_EXPLAIN_SYSTEM, groupExplainPrompt, readGroupExplanation, safeGroupExplanation } from "./group-explain.ts";
import { UNCERTAIN_WRITE_ADVICE, VERIFY_WRITE } from "./error-group-fix.ts";

describe("readGroupExplanation", () => {
  it("reads the cause and fix from a fenced JSON reply and folds whitespace", () => {
    const raw = '```json\n{"cause": "The Bash step ran  npm run lint,\\nwhich has no script.", "fix": "Add a lint script to package.json."}\n```';
    expect(readGroupExplanation(raw)).toEqual({ cause: "The Bash step ran npm run lint, which has no script.", fix: "Add a lint script to package.json." });
  });

  it("returns null when the fix is missing or the reply is not JSON", () => {
    expect(readGroupExplanation('{"cause": "x"}')).toBeNull();
    expect(readGroupExplanation("I think it failed because of the network.")).toBeNull();
  });

  it("adds the verify-write step to a fix that says to retry, resend or rerun", () => {
    for (const fix of ["Retry the charge call up to 3 times.", "Resend the email.", "Rerun the export job."]) {
      const read = readGroupExplanation(JSON.stringify({ cause: "c", fix }))!.fix;
      expect(read).toMatch(/original request status/);
      expect(read.length).toBeLessThanOrEqual(500);
    }
    expect(readGroupExplanation(JSON.stringify({ cause: "c", fix: "word retry ".repeat(80) }))!.fix).toMatch(/idempotency key/);
    expect(readGroupExplanation(JSON.stringify({ cause: "c", fix: "Add a lint script." }))!.fix).toBe("Add a lint script.");
  });

  it("cuts a long fix so one reply can't fill the error groups list", () => {
    const fix = readGroupExplanation(JSON.stringify({ cause: "c", fix: "word ".repeat(400) }))!.fix;
    expect(fix.length).toBeLessThanOrEqual(500);
    expect(fix.endsWith("...")).toBe(true);
  });
});

describe("groupExplainPrompt", () => {
  it("names the repeated error and lists the run's failed step", () => {
    const prompt = groupExplainPrompt({ tool: "Bash", errorType: "tool_error", message: "Bash exited with code 1: Missing script: lint" }, [
      { spanId: "a", spanType: "tool", toolName: "Bash", createdAt: "2026-12-14T08:00:00Z", latencyMs: 40, errorType: "tool_error", errorMessage: "Missing script: lint" },
    ] as never);
    expect(prompt).toContain("Repeated error: Bash: tool_error: Bash exited with code 1: Missing script: lint");
    expect(prompt).toContain("FAILED tool_error");
  });

  it("hides a password in the error and in the steps", () => {
    const text = "login failed, password=Hunter2Blue9";
    const prompt = groupExplainPrompt({ tool: "db", errorType: "AuthError", message: text }, [
      { spanId: "a", spanType: "tool", toolName: "db", createdAt: "2026-12-14T08:00:00Z", latencyMs: 40, errorType: "AuthError", errorMessage: text },
    ] as never);
    expect(prompt).toContain("Repeated error: db: AuthError: login failed");
    expect(prompt).not.toContain("Hunter2Blue9");
  });
});

it("requires the model to account for uncertain write outcomes", () => {
  expect(GROUP_EXPLAIN_SYSTEM).toMatch(/original request status/i);
  expect(GROUP_EXPLAIN_SYSTEM).toMatch(/idempotency key/i);
});

describe("uncertain writes", () => {
  const refund = { tool: "issue_refund", errorType: "ECONNRESET", message: "read ECONNRESET" };
  const wordings = [
    "Submit the payment again.",
    "Retry the refund immediately.",
    "Call issue_refund a second time with the same amount.",
    "Resend the request once more after a short pause.",
    "Replay the call with exponential backoff.",
    "Re-issue the refund.",
  ];

  it("replaces every repeat instruction for an uncertain write with the verify-first advice, without a conflicting action", () => {
    for (const fix of wordings) {
      const read = readGroupExplanation(JSON.stringify({ cause: "The connection was reset.", fix }), refund)!;
      expect(read.fix).toContain(VERIFY_WRITE);
      expect(read.fix).not.toMatch(/submit|immediately|second time|once more|replay|re-issue/i);
      expect(read.cause).toBe("The connection was reset.");
    }
  });

  it("drops any model fix for an uncertain write, not only the ones that say retry", () => {
    const read = readGroupExplanation(JSON.stringify({ cause: "c", fix: "Call the refund endpoint with the same body." }), { tool: "issue_refund", errorType: "timeout", message: "request timed out" })!;
    expect(read.fix).toContain(VERIFY_WRITE);
    expect(read.fix).not.toMatch(/same body/);
  });

  it("reads the uncertainty from the model's cause when the group has no message", () => {
    const read = safeGroupExplanation({ cause: "The charge call returned 503 after the card was sent.", fix: "Retry the charge." }, { tool: "charge_card" });
    expect(read.fix).toContain(VERIFY_WRITE);
  });

  it("cleans an unsafe saved explanation the same way as a fresh one", () => {
    const saved = { cause: "Timed out.", fix: "Retry the refund immediately. For writes, check the original request status first." };
    const read = safeGroupExplanation(saved, refund);
    expect(read.fix).toContain(VERIFY_WRITE);
    expect(read.fix).not.toMatch(/immediately/);
    expect(safeGroupExplanation(read, refund)).toEqual(read);
  });

  it("treats tools named like lookups as possible writes", () => {
    const wordings = ["Submit the payment again.", "Retry the call with backoff.", "Call the endpoint with the same body."];
    for (const tool of ["get_or_create_payment", "check_and_charge", "get_order", "search_orders", "find_and_refund"]) {
      for (const fix of wordings) {
        const group = { tool, errorType: "ECONNRESET", message: "Connection reset" };
        expect(safeGroupExplanation({ cause: "Connection reset", fix }, group).fix).toBe(UNCERTAIN_WRITE_ADVICE);
        expect(readGroupExplanation(JSON.stringify({ cause: "Connection reset", fix }), group)!.fix).toBe(UNCERTAIN_WRITE_ADVICE);
      }
    }
  });

  it("does not let a generated fix start a payment even when the failure was a plain error", () => {
    const group = { tool: "get_order", errorType: "tool_error", message: "404 order not found" };
    const read = safeGroupExplanation({ cause: "The order id is wrong.", fix: "Charge the customer's card for the order total." }, group);
    expect(read.fix).not.toMatch(/charge the customer/i);
    expect(read.fix).toContain(VERIFY_WRITE);
  });

  it("requires verification for ambiguous model labels and keeps unrelated fixes", () => {
    const model = { tool: "gpt-4o", errorType: "ECONNRESET", message: "socket hang up" };
    expect(safeGroupExplanation({ cause: "c", fix: "Retry with backoff." }, model).fix).toBe(UNCERTAIN_WRITE_ADVICE);
    expect(safeGroupExplanation({ cause: "c", fix: "Add a lint script." }, { tool: "Bash", errorType: "tool_error", message: "Missing script: lint" }).fix).toBe("Add a lint script.");
  });
});

it("does not trust financial actions even when the label looks like a model", () => {
  for (const tool of ["gpt-charge", "openai/issue_refund", "gpt-4o"]) {
    const group = { tool, errorType: "ECONNRESET" };
    const saved = { cause: "Connection reset", fix: "Submit the payment again." };
    expect(safeGroupExplanation(saved, group).fix).toBe(UNCERTAIN_WRITE_ADVICE);
    expect(readGroupExplanation(JSON.stringify(saved), group)?.fix).toBe(UNCERTAIN_WRITE_ADVICE);
  }
});
