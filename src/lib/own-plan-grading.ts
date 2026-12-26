/**
 * Copy text for running AI checks through the person's own coding agent, so the grading uses the
 * Claude, ChatGPT, Grok or OpenCode plan they already pay for instead of a model key on Uncoil.
 */
export const CONNECT_PROMPT = "Connect this agent to Uncoil using uncoil.dev/connect.md";

/** The prompt that asks a connected agent to grade recent runs with the project's AI checks. */
export function gradePrompt(runs = 20) {
  const count = Math.min(100, Math.max(1, Math.floor(runs) || 20));
  return [
    `Grade my Uncoil AI checks on my ${count} newest runs.`,
    "Use the Uncoil MCP tools: call list_ai_checks for the rubrics, list_runs for the runs, and read_run_to_grade to read each one. Use get_run and get_span when that tool cannot read a run, or for a rubric about single steps.",
    "Score each run from 0 to 1 by each rubric and save every grade with save_ai_check_grade, with one or two plain sentences on why.",
    "If the Uncoil tools are missing, first follow uncoil.dev/connect.md.",
  ].join(" ");
}

/** A link that opens Claude Code with the prompt typed in; the person still presses Enter. */
export function claudeCodeLink(prompt: string) {
  return `claude-cli://open?q=${encodeURIComponent(prompt)}`;
}

/** Why there is no "Sign in with Claude / ChatGPT / Grok" button, in plain words. */
export const NO_PLAN_SIGN_IN =
  "Why no Sign in with Claude, ChatGPT or Grok button? Anthropic does not allow other services to use Claude plan logins, and ChatGPT and SuperGrok plan sign-in is open only to partners they pick. Your own agent doing the grading on your computer is the way they allow.";
