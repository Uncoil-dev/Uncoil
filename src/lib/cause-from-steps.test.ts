import { describe, expect, it } from "vitest";
import { causeFromSteps, sentenceText } from "./cause-from-steps";
import { shortStepFix } from "./error-group-fix";
import { failureLine } from "./failure-line";
import type { FixPromptSpan } from "./fix-prompt";

type Step = Partial<FixPromptSpan>;
const steps = (asked: string, ...list: Step[]): FixPromptSpan[] => [{ toolName: "agent", spanType: "agent", input: asked, latencyMs: 9000 }, ...list].map((over, i) => ({
  spanId: `s${i}`, parentSpanId: i ? "s0" : "", spanType: "tool", input: "", output: "", modelId: "", toolName: "", errorType: "", errorMessage: "", latencyMs: 100,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), ...over,
}));
const tool = (toolName: string, input: unknown, output: unknown): Step => ({ toolName, input: JSON.stringify(input), output: JSON.stringify(output) });
const model = (input: string, output: unknown): Step => ({ spanType: "llm", modelId: "claude-sonnet-5-6", input, output: JSON.stringify(output) });
const fails = (toolName: string, input: unknown, errorMessage: string, errorType = "Error"): Step => ({ toolName, input: JSON.stringify(input), errorMessage, errorType });
const say = (spans: FixPromptSpan[]) => {
  const cause = causeFromSteps(spans, spans.at(-1)!.spanId);
  return cause && `${sentenceText(cause.title)} | ${sentenceText(cause.detail)}`;
};
const order = tool("find_order", { id: "o1" }, { id: "o1", total: { amount: 49 }, region: null });

describe("causeFromSteps", () => {
  it.each([
    ["amount must be a number above 0, got undefined", "Error"],
    ["refund() missing 1 required positional argument: 'amount'", "TypeError"],
    ["1 validation error for Refund\namount\n  Field required [type=missing]", "ValidationError"],
    ['[{"code":"invalid_type","received":"undefined","path":["amount"]}]', "ZodError"],
  ])("names a value that an earlier step returned: %s", (message, type) => {
    const input = type === "TypeError" ? { args: [], kwargs: { id: "o1" } } : { id: "o1" };
    expect(say(steps("refund o1", order, fails("refund", input, message, type)))).toBe("`refund` got no `amount` | `find_order`, the step before, returned `total.amount`: 49. It wasn't passed on.");
  });

  it("says where a value was empty, and what a search did not find", () => {
    expect(say(steps("deploy", order, model("x", "y"), fails("deploy", { region: null, size: 2 }, "Cannot read properties of null (reading 'trim')")))).toBe("`deploy` got no `region` | `find_order` returned it empty.");
    expect(say(steps("refund me", tool("search_orders", { q: "me" }, []), fails("refund", { order_id: null }, "order_id is required")))).toBe("`refund` got no `order_id` | `search_orders`, the step before, found nothing.");
  });

  const invents = (asked: string, value: string, message = `policy ${value} not found`) => steps(asked, model(asked, { tool: "get_policy", args: { id: value } }), fails("get_policy", { id: value }, message, "NotFoundError"));
  it("says when the model used an id that nothing gave it", () => {
    expect(say(invents("How much leave do I get?", "POL-2291"))).toBe("`get_policy` couldn't find `POL-2291` | No earlier step returned it and it isn't in the request, so the model probably made it up.");
  });

  it.each([
    ["the value was given", steps("refund", order, fails("refund", { amount: 49 }, "amount is required"))],
    ["it was given under a longer name", steps("refund", order, fails("refund", { total_amount: 4900 }, "amount is required"))],
    ["it was passed on under another name", steps("refund", order, fails("refund", { sum: 49 }, "amount is required"))],
    ["it was given by position", steps("refund", order, fails("refund", { args: ["o1"], kwargs: {} }, "amount is required"))],
    ["two steps returned different values", steps("refund", order, tool("find_order", {}, { amount: 12 }), fails("refund", { id: "o1" }, "amount is required"))],
    ["the earlier value is hidden", steps("invite", tool("get_user", {}, { email: "[REDACTED_EMAIL]" }), fails("invite", { user: "Bo" }, "email is required"))],
    ["a function inside the tool lacks it", steps("refund", order, fails("refund", { args: [], kwargs: { id: "o1" } }, "_post() missing 1 required positional argument: 'amount'", "TypeError"))],
    ["the tool's own data lacks it", steps("refund", order, fails("refund", { id: "o1" }, "'amount'", "KeyError"))],
    ["a person has to give it", steps("refund", tool("check", {}, { approval: "pending" }), fails("refund", { id: "o1" }, "approval is required"))],
    ["the name fits many things", steps("add a customer", tool("find_item", {}, { name: "Trail 2" }), fails("add_customer", { plan: "pro" }, "name is required"))],
    ["the empty search was for something else", steps("refund", tool("get_weather", {}, []), fails("refund", { order_id: null }, "order_id is required"))],
    ["the service refused the key", steps("refund", order, fails("refund", { id: "o1" }, "401 Unauthorized: amount is required"))],
    ["the id is in the request", invents("open POL-2291", "POL-2291")],
    ["the id is built from the request", invents("open policy 2291", "POL-2291")],
    ["a date can be worked out", invents("yesterday's policy", "2026-11-01")],
    ["a program is missing", invents("list files", "foo-cli", "foo-cli: command not found")],
    ["the model's input is not recorded", invents("", "POL-2291").map((step) => (step.modelId ? { ...step, input: "" } : step))],
    ["an earlier result was cut", [...steps("leave?", { ...tool("list_policies", {}, ""), output: '["POL-1","POL-2… [truncated 90 chars]' }, model("leave?", { id: "POL-2291" }), fails("get_policy", { id: "POL-2291" }, "POL-2291 not found"))]],
  ])("stays quiet when %s", (_why, spans) => { expect(say(spans)).toBeNull(); });

  it("leaves out a step that was still running", () => {
    expect(say(steps("refund", { ...order, latencyMs: 5000 }, fails("refund", { id: "o1" }, "amount is required")))).toBeNull();
  });
});

describe("failureLine", () => {
  const line = (spans: FixPromptSpan[], endedRun = true) => { const { title, line } = failureLine(spans, spans.at(-1)!, endedRun); return `${sentenceText(title)} | ${sentenceText(line)}`; };

  it("puts a refusal before the earlier steps, and the earlier steps before a known error", () => {
    expect(line(steps("refund", order, fails("refund", { id: "o1" }, "401 Unauthorized: amount is required")))).toMatch(/^`refund` was refused: the key or token didn't work/);
    expect(line(steps("refund", order, fails("refund", { id: "o1" }, "amount is required", "ValidationError")))).toMatch(/^`refund` got no `amount`/);
  });

  it("falls back to the exit code, then to the error's own words", () => {
    expect(line(steps("x", fails("sync", {}, "3", "SystemExit")))).toBe("`sync` failed and the run ended there | The program stopped itself with exit code 3.");
    expect(line(steps("x", fails("charge_card", {}, "card_2 was declined by the bank\nmore")), false)).toBe("`charge_card` failed | “card_2 was declined by the bank”. Claude can look for the reason in your agent's code.");
    expect(line(steps("x", fails("load", {}, "404 page not found")))).toBe("`load` couldn't find what it was asked for | “404 page not found”");
  });

  it("warns before a repeat only when the call may have changed something", () => {
    expect(line(steps("x", fails("issue_refund", {}, "timed out after 30s")))).toContain("It may still have gone through.");
    expect(line(steps("x", fails("get_order", {}, "timed out after 30s")))).toContain("Try again, or give it more time.");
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
      if (errorType !== "tool_error") expect(known?.line?.length ?? 0).toBeLessThanOrEqual(110);
    }
  });
});
