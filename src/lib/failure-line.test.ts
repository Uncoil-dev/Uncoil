import { describe, expect, it } from "vitest";
import { sentenceText } from "./cause-from-steps";
import { shortStepFix } from "./error-group-fix";
import { failureLine, type AfterFailure } from "./failure-line";
import type { FixPromptSpan } from "./fix-prompt";

type Step = Partial<FixPromptSpan>;
const steps = (asked: string, ...list: Step[]): FixPromptSpan[] => [{ toolName: "agent", spanType: "agent", input: asked, latencyMs: 9000 }, ...list].map((over, i) => ({
  spanId: `s${i}`, parentSpanId: i ? "s0" : "", spanType: "tool", input: "", output: "", modelId: "", toolName: "", errorType: "", errorMessage: "", latencyMs: 100,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), ...over,
}));
const tool = (toolName: string, input: unknown, output: unknown): Step => ({ toolName, input: JSON.stringify(input), output: JSON.stringify(output) });
const fails = (toolName: string, input: unknown, errorMessage: string, errorType = "Error"): Step => ({ toolName, input: JSON.stringify(input), errorMessage, errorType });
const order = tool("find_order", { id: "o1" }, { id: "o1", total: { amount: 49 }, region: null });

describe("failureLine", () => {
  const line = (spans: FixPromptSpan[], after: AfterFailure = "ended") => { const { title, line } = failureLine(spans, spans.at(-1)!, after); return `${sentenceText(title)} | ${sentenceText(line)}`; };

  it("puts a refusal before the earlier steps, and the earlier steps before a known error", () => {
    expect(line(steps("refund", order, fails("refund", { id: "o1" }, "401 Unauthorized: amount is required")))).toMatch(/^`refund` was refused: the key or token didn't work/);
    expect(line(steps("refund", order, fails("refund", { id: "o1" }, "amount is required", "ValidationError")))).toMatch(/^`refund` got no `amount`/);
  });

  it("names the call that was repeated until the step limit", () => {
    const spans = steps("stock", ...[1, 2, 3].map(() => tool("get_stock", { sku: "A1" }, "busy")));
    Object.assign(spans[0], { errorType: "MaxTurnsExceeded", errorMessage: "Max turns (4) exceeded" });
    const { title, line: said } = failureLine(spans, spans[0], "ended");
    expect(`${sentenceText(title)} | ${sentenceText(said)}`).toBe("The agent hit its step limit before it was done | `get_stock` ran 3 times with the same input and gave the same result each time.");
  });

  it("says which step used up the time limit of the run", () => {
    const spans = steps("export", { toolName: "slow_export", errorType: "CancelledError", errorMessage: "CancelledError", latencyMs: 7990 });
    Object.assign(spans[0], { errorType: "TimeoutError", errorMessage: "TimeoutError" });
    expect(line(spans)).toBe("`slow_export` was still running when the time limit was hit | It took most of the run's time. It may still have gone through. Check that before you run it again.");
  });

  it("falls back to the exit code, then to the error's own words", () => {
    expect(line(steps("x", fails("sync", {}, "3", "SystemExit")))).toBe("`sync` failed and the run ended there | The program stopped itself with exit code 3.");
    expect(line(steps("x", fails("charge_card", {}, "card_2 was declined by the bank.\nmore")), "unknown")).toBe("`charge_card` failed | “card_2 was declined by the bank”. A coding tool can look for the reason in your agent's code.");
    expect(line(steps("x", fails("load", {}, "404 page not found")))).toBe("`load` couldn't find what it was asked for | “404 page not found”.");
  });

  it.each([
    ['[\n  {\n    "code": "invalid_type",\n    "path": ["amount"],\n    "message": "Required"\n  }\n]', "“amount: Required”."],
    ['{\n  "error": {\n    "message": "The card has expired."\n  }\n}', "“The card has expired”."],
    ['Traceback (most recent call last):\n  File "a.py", line 3, in pay\nValueError: card has expired', "“ValueError: card has expired”."],
    ["error", "The step was marked as failed without a message."],
    ["EACCES: open '/var/out.csv' as jo@example.com, sk-proj-abcdefghijklmnopqrstuvwxyz123456", "“EACCES: open '/var/out.csv' as [REDACTED_EMAIL], [REDACTED_API_KEY]”."],
  ])("quotes the part of an error that says something, without secrets: %s", (message, words) => {
    expect(line(steps("x", fails("pay", {}, message, "otel_error")))).toContain(words);
  });

  it("does not blame a key for a file, or a time limit for a rejected setting", () => {
    expect(line(steps("x", fails("write_report", {}, "EACCES: permission denied, open '/var/out.csv'")))).toBe("`write_report` wasn't allowed to do that | “EACCES: permission denied, open '/var/out.csv'”.");
    expect(line(steps("x", fails("search", {}, "timeout must be a positive number")))).toMatch(/^`search` failed and the run ended there/);
    expect(line(steps("x", fails("search", {}, "got an unexpected keyword argument 'timeout'")))).not.toContain("hit a timeout");
    for (const real of ["timeout of 5000ms exceeded", "Request timeout", '{"code":"timeout"}', "ETIMEDOUT", "ReadTimeout"]) expect(line(steps("x", fails("search", {}, real)))).toContain("hit a timeout");
  });

  it("warns before a repeat only when the call may have changed something", () => {
    expect(line(steps("x", fails("issue_refund", {}, "timed out after 30s")))).toContain("It may still have gone through.");
    expect(line(steps("x", fails("get_order", {}, "timed out after 30s")))).toContain("Try again, or give it more time.");
  });

  it("says first that the run went on, and then why the step failed", () => {
    const lacksAmount = steps("refund", order, fails("refund", { id: "o1" }, "amount is required", "ValidationError"));
    expect(line(lacksAmount, "went on")).toBe("`refund` failed, but the run went on after it | `refund` got no `amount`. `find_order`, the step before, returned `total.amount`: 49. It wasn't passed on.");
    expect(line(steps("x", fails("get_order", {}, "timed out after 30s")), "running")).toBe("`get_order` failed. The run is still going. | `get_order` hit a timeout. Try again, or give it more time.");
  });

  // One error for each rule, in the words services use.
  it.each([
    ["Timeout", "timed out"], ["Error", "ECONNREFUSED"], ["Error", "503 Service Unavailable"], ["Error", "expected ISO code no, got Norway"], ["Error", "402 Payment Required"],
    ["Error", "429 Too Many Requests"], ["Error", "maximum context length exceeded"], ["Error", "403 Forbidden"], ["Error", "invalid tool arguments"], ["Error", "Unexpected token } in JSON"],
    ["Error", "does not exist"], ["ValidationError", "zip must have 5 digits"], ["Error", "unknown tool: fly"], ["Error", "max iterations reached"], ["Error", "blocked by content filter"], ["Error", "request refused"],
    ["tool_error", 'npm exited with code 1: Missing script: "test"'], ["tool_error", "bash exited with code 127: bash: jq: command not found"], ["tool_error", "git was not allowed to run"],
  ])("keeps the line for a known error short: %s %s", (errorType, errorMessage) => {
    for (const step of [{ toolName: "issue_refund", spanType: "tool" }, { modelId: "claude-sonnet-5-6", spanType: "llm" }]) {
      const known = shortStepFix({ ...step, errorType, errorMessage });
      if (errorMessage === "blocked by content filter" ? step.spanType === "llm" : errorMessage === "request refused" ? step.spanType === "tool" : true) expect(known, errorMessage).not.toBeNull();
      expect(known?.title.length ?? 0).toBeLessThanOrEqual(110);
      expect(known?.line?.length ?? 0).toBeLessThanOrEqual(110);
    }
  });
});
