import { describe, expect, it } from "vitest";
import { groupExplainPrompt, readGroupExplanation } from "./group-explain.ts";

describe("readGroupExplanation", () => {
  it("reads the cause and fix from a fenced JSON reply and folds whitespace", () => {
    const raw = '```json\n{"cause": "The Bash step ran  npm run lint,\\nwhich has no script.", "fix": "Add a lint script to package.json."}\n```';
    expect(readGroupExplanation(raw)).toEqual({ cause: "The Bash step ran npm run lint, which has no script.", fix: "Add a lint script to package.json." });
  });

  it("returns null when the fix is missing or the reply is not JSON", () => {
    expect(readGroupExplanation('{"cause": "x"}')).toBeNull();
    expect(readGroupExplanation("I think it failed because of the network.")).toBeNull();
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
