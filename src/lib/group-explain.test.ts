import { describe, expect, it } from "vitest";
import { GROUP_EXPLAIN_SYSTEM, groupExplainPrompt, readGroupExplanation, safeGroupExplanation } from "./group-explain.ts";
import { VERIFY_WRITE } from "./error-group-fix.ts";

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

  it("keeps a safe repeat for a read-only tool and leaves unrelated fixes alone", () => {
    const search = { tool: "search_orders", errorType: "ECONNRESET", message: "socket hang up" };
    expect(safeGroupExplanation({ cause: "c", fix: "Retry the search twice with backoff." }, search).fix).toBe("Retry the search twice with backoff.");
    expect(safeGroupExplanation({ cause: "c", fix: "Add a lint script." }, { tool: "Bash", errorType: "tool_error", message: "Missing script: lint" }).fix).toBe("Add a lint script.");
  });
});
