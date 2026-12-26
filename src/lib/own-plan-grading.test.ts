import { describe, expect, it } from "vitest";
import { claudeCodeLink, gradePrompt } from "./own-plan-grading";

describe("own plan grading prompt", () => {
  it("names every MCP step the agent needs and keeps the run count sane", () => {
    const prompt = gradePrompt(500);
    expect(prompt).toContain("100 newest runs");
    for (const tool of ["list_ai_checks", "list_runs", "read_run_to_grade", "get_run", "get_span", "save_ai_check_grade"]) expect(prompt).toContain(tool);
    expect(gradePrompt(Number.NaN)).toContain("20 newest runs");
  });

  it("opens Claude Code with the prompt typed in and fits its 5,000 character link limit", () => {
    const link = claudeCodeLink(gradePrompt());
    expect(decodeURIComponent(link.replace("claude-cli://open?q=", ""))).toBe(gradePrompt());
    expect(gradePrompt().length).toBeLessThan(5000);
  });
});
