import { describe, expect, it } from "vitest";
import { GROUP_EXPLAIN_SYSTEM, groupExplainPrompt, readGroupExplanation } from "./group-explain.ts";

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
