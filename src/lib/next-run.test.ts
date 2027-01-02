import { describe, expect, it } from "vitest";
import { sentenceText } from "./cause-from-steps";
import type { FixPromptSpan } from "./fix-prompt";
import { checkRun, describeNextRun, timeAgo, type LaterRun, type RunCheck } from "./next-run";

type Step = Partial<FixPromptSpan>;
const run = (asked: string, ...list: Step[]): FixPromptSpan[] => [{ toolName: "agent", spanType: "agent", input: asked }, ...list].map((over, i) => ({
  spanId: `s${i}`, parentSpanId: i ? "s0" : "", spanType: "tool", input: "", output: "", modelId: "", toolName: "", errorType: "", errorMessage: "",
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(), ...over,
}));
const refund = (errorMessage = "", over: Step = {}): Step => ({ toolName: "issue_refund", input: '{"id":7}', errorType: errorMessage && "Error", errorMessage, ...over });
const failedRun = run("Refund order 7", { toolName: "find_order" }, refund("order 7: no amount"));
const check = (steps: FixPromptSpan[], over: Partial<LaterRun> = {}) => checkRun(failedRun, "s2", { runId: "r2", at: 0, environment: "production", failed: false, steps, ...over })!;

describe("checkRun", () => {
  it("tells apart going through, the same error, another error and never getting there", () => {
    expect(check(run("Refund order 7", refund()))).toMatchObject({ outcome: "passed", asked: "same", brokeAt: undefined });
    expect(check(run("Refund order 7", refund("order 9: no amount"))).outcome).toBe("same error");
    expect(check(run("Refund order 7", refund("card declined")))).toMatchObject({ outcome: "other error", error: "card declined" });
    expect(check(run("Refund order 7", { toolName: "find_order" })).outcome).toBe("not reached");
  });

  it("counts a failure that a retry got past as gone through", () => {
    expect(check(run("Refund order 7", refund("order 7: no amount"), refund())).outcome).toBe("passed");
  });

  it("does not count an earlier call of the step as the one that failed", () => {
    const second = run("Refund both", refund(), refund("order 8: no amount", { input: '{"id":8}' }));
    const at = (steps: FixPromptSpan[]) => checkRun(second, "s2", { runId: "r2", at: 0, environment: "", failed: false, steps })!.outcome;
    expect(at(run("Refund both", refund()))).toBe("called less");
    expect(at(run("Refund both", refund(), refund("", { input: '{"id":8,"amount":4}' })))).toBe("other input");
    expect(at(run("Refund both", refund("", { input: '{"id":8}' })))).toBe("passed");
  });

  it("takes a call as gone through only when it had the input of the call that failed", () => {
    const now = (over: Step) => check(run("Refund order 7", refund("", over))).outcome;
    expect(now({ input: '{ "id": 7 }' })).toBe("passed");
    expect(now({ input: '{"id":8}' })).toBe("other input");
    const long = (id: string) => run("Refund", refund("", { input: `{"id":${id}}` }));
    expect(checkRun(run("Refund", refund("no amount", { input: '{"id":1234567890123456788}' })), "s1", { runId: "r2", at: 0, environment: "", failed: false, steps: long("1234567890123456789") })!.outcome).toBe("other input");
    for (const input of ["", '{"id":"[REDACTED]"}']) expect(now({ input }), input).toBe("input unknown");
    // A fix may change what a model is sent, and a model call acts on nothing by itself.
    const model = (input: string, errorMessage = ""): Step => ({ spanType: "llm_call", modelId: "m", input, errorType: errorMessage && "Error", errorMessage });
    expect(checkRun(run("Hi", model("long", "too long")), "s1", { runId: "r2", at: 0, environment: "", failed: false, steps: run("Hi", model("short")) })!.outcome).toBe("passed");
  });

  it("does not say an agent went through when it failed again with a failed step inside it", () => {
    const failed = { errorType: "Error", errorMessage: "no answer from the model" };
    const [before, after] = [run("Write a report"), run("Write a report", { toolName: "search", errorType: "Error", errorMessage: "search is down" })];
    for (const steps of [before, after]) Object.assign(steps[0], failed);
    expect(checkRun(before, "s0", { runId: "r2", at: 0, environment: "", failed: true, steps: after })).toMatchObject({ outcome: "same error" });
  });

  it("names the step that broke the run further on", () => {
    expect(check(run("Refund order 7", refund(), { toolName: "send_mail", errorType: "Error", errorMessage: "no address" }), { failed: true })).toMatchObject({ outcome: "passed", brokeAt: "send_mail" });
  });

  it("compares requests only when both can be read whole", () => {
    expect(check(run("Refund  order 7\n", refund())).asked).toBe("same");
    expect(check(run("Refund order 8", refund())).asked).toBe("other");
    const chat = JSON.stringify({ messages: ["Hi", "Refund order 7"].map((content) => ({ role: "user", content })) });
    for (const asked of ["", "Refund [REDACTED_EMAIL]", "Refund order 7 [truncated 20 characters]", chat]) expect(check(run(asked, refund())).asked, asked).toBe("unknown");
  });
});

describe("describeNextRun", () => {
  const now = Date.UTC(2026, 0, 1, 12);
  const later = (minutesAgo: number, over: Partial<RunCheck> = {}): RunCheck => ({ runId: `r${minutesAgo}`, at: now - minutesAgo * 60_000, environment: "production", outcome: "passed", asked: "same", ...over });
  const said = (checks: RunCheck[], over: { all?: boolean; running?: boolean; environment?: string } = {}) => {
    const next = describeNextRun(checks, { step: { step: "s2", name: "issue_refund" }, environment: "production", request: "Refund order 7", all: true, now, ...over })!;
    return `${next.tone}: ${sentenceText(next.title)} | ${next.line}`;
  };

  it("says what the one run since did", () => {
    expect(said([later(2)])).toBe("good: `issue_refund` went through in the next run | The agent was asked the same thing, 2 minutes ago.");
    expect(said([later(2, { asked: "other" })])).toBe("unsure: `issue_refund` went through in the next run, but it was asked something else | To be sure, ask it the same: “Refund order 7”.");
    expect(said([later(2, { asked: "unknown" })])).toBe("unknown: `issue_refund` went through in the next run | We can't see what it was asked, so check that run.");
    expect(said([later(2, { outcome: "same error" })])).toBe("bad: `issue_refund` failed the same way again | In the next run, 2 minutes ago. If that run had the fix, tell your coding tool it still fails.");
    expect(said([later(2, { outcome: "other error", error: "card declined." })])).toBe("bad: `issue_refund` now fails with another error | “card declined”.");
    expect(said([later(2, { outcome: "not reached" })])).toBe("unsure: The next run didn't get to `issue_refund` | It may have ended before that, or taken another way.");
    expect(said([later(2, { outcome: "other input" })])).toBe("unsure: `issue_refund` went through in the next run, but with other input | It may have acted on something else than the call that failed here, so check that run.");
    expect(said([later(2, { outcome: "input unknown" })])).toBe("unknown: `issue_refund` went through in the next run | We can't see whether it got the same input as the call that failed here, so check that run.");
    expect(said([later(2, { brokeAt: "send_mail" })])).toMatch(/^unsure: `issue_refund` went through in the next run, but `send_mail` failed/);
  });

  it("prefers a run that was asked the same thing, then one that got to the step", () => {
    expect(said([later(1, { asked: "other" }), later(5)])).toContain("went through in a later run |");
    expect(said([later(1, { outcome: "not reached", asked: "unknown" }), later(5, { asked: "unknown" })])).toContain("went through in a later run |");
    expect(describeNextRun([], { step: { step: "s2", name: "x" }, environment: "", all: true, now })).toBeNull();
  });

  it("gets surer with each run, and less sure when one failed after the good one", () => {
    expect(said([later(1), later(5), later(9)])).toMatch(/^good: .* in the newest run .*So did the other 2 runs since\.$/);
    expect(said([later(1), later(5, { outcome: "same error" }), later(9)])).toMatch(/^good: .*It still failed in 1 of the 3 runs since\.$/);
    expect(said([later(1, { outcome: "same error", asked: "other" }), later(5)])).toMatch(/^unsure: .*It still failed in 1 of the 2 runs since\.$/);
    // Without every run in hand there is nothing to count, and "next" would be a guess.
    expect(said([later(1), later(5)], { all: false })).toBe("good: `issue_refund` went through in the newest run | The agent was asked the same thing, 1 minute ago.");
    expect(said([later(1)], { all: false, running: true })).toContain("went through in a later run |");
  });

  it("points out another environment", () => {
    expect(said([later(2, { environment: "development" })])).toContain("That run was in development, this one in production.");
    expect(said([later(2, { environment: "" })])).not.toContain("That run was in");
  });

  it("writes times out in words", () => {
    expect([0, 1, 59, 60, 60 * 47, 60 * 72].map((minutes) => timeAgo(now - minutes * 60_000, now))).toEqual(["just now", "1 minute ago", "59 minutes ago", "1 hour ago", "1 day ago", "3 days ago"]);
  });
});
