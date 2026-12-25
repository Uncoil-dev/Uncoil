import assert from "node:assert/strict";
import test from "node:test";
import { checkIdleMinutes, checkTrigger, sessionDueForCheck, estimatedGradeCost, gradeFailureStatus, JudgeKeyMissingError, judgeModel, judgeModelNotice, JUDGE_MODELS, startOfUtcDay, stepMatches } from "../../convex/autoScoring.ts";

test("no rule grades every step", () => {
  assert.equal(stepMatches(undefined, { spanType: "llm_call" }), true);
  assert.equal(stepMatches({ when: "every" }, {}), true);
});

test("failed and end-of-run rules pick only those steps", () => {
  assert.equal(stepMatches({ when: "failed" }, { spanType: "error" }), true);
  assert.equal(stepMatches({ when: "failed" }, { spanType: "llm_call" }), false);
  assert.equal(stepMatches({ when: "run_end" }, { spanType: "run_end" }), true);
  assert.equal(stepMatches({ when: "run_end" }, { spanType: "tool_call" }), false);
});

test("the model filter ignores case and needs a model", () => {
  assert.equal(stepMatches({ when: "every", modelContains: "GPT-4o" }, { modelId: "gpt-4o-mini" }), true);
  assert.equal(stepMatches({ when: "every", modelContains: "claude" }, { modelId: "gpt-4o-mini" }), false);
  assert.equal(stepMatches({ when: "every", modelContains: "claude" }, {}), false);
});

test("triggers are checked before saving", () => {
  assert.equal(checkTrigger({ when: "failed", dailyLimit: 50 }), null);
  assert.match(checkTrigger({ when: "failed", dailyLimit: 0 }) ?? "", /daily cap/);
  assert.match(checkTrigger({ when: "failed", dailyLimit: 1.5 }) ?? "", /daily cap/);
  assert.match(checkTrigger({ when: "failed", dailyLimit: 1_000_000 }) ?? "", /daily cap/);
});

test("only approved judge models are known, with a cost estimate", () => {
  assert.ok(judgeModel("gpt-6-luna"));
  assert.ok(judgeModel("gpt-4o-mini"), "checks saved with the old model still open and save");
  assert.equal(JUDGE_MODELS.some((model) => model.id.startsWith("gpt-4")), false);
  assert.equal(judgeModel("some-other-model"), undefined);
  assert.ok(estimatedGradeCost("gpt-4o-mini") > 0 && estimatedGradeCost("gpt-4o-mini") < 0.01);
});

test("a check with a judge model that OpenAI switches off says what replaces it, before and after", () => {
  assert.match(judgeModelNotice("gpt-4o-mini", Date.UTC(2026, 11, 23)) ?? "", /switches off GPT-4o mini on January 14, 2027.*moves to GPT-6 Luna/);
  assert.match(judgeModelNotice("gpt-4.1-mini", Date.UTC(2027, 0, 20)) ?? "", /now uses GPT-6 Luna/);
  assert.equal(judgeModelNotice("gpt-6-luna"), null);
  assert.equal(judgeModelNotice(undefined), null);
});

test("the daily window starts at midnight UTC", () => {
  assert.equal(startOfUtcDay(Date.UTC(2026, 9, 21, 22, 13)), Date.UTC(2026, 9, 21));
});

test("a grade that could not run because no model key is set is skipped, other failures are errors", () => {
  assert.equal(gradeFailureStatus(new JudgeKeyMissingError()), "skipped");
  assert.equal(gradeFailureStatus(new Error("Judge request failed")), "error");
  assert.equal(gradeFailureStatus("boom"), "error");
});

test("a chat is checked once it has been quiet long enough, and again only after new activity", () => {
  const lastSeenAt = "2026-12-09T10:00:00.000Z";
  const at = (minutes: number) => Date.parse(lastSeenAt) + minutes * 60_000;
  assert.equal(sessionDueForCheck({ lastSeenAt }, at(29), 30), false);
  assert.equal(sessionDueForCheck({ lastSeenAt }, at(30), 30), true);
  assert.equal(sessionDueForCheck({ lastSeenAt, checkedAt: at(31) }, at(90), 30), false);
  assert.equal(sessionDueForCheck({ lastSeenAt: "2026-12-09T11:00:00.000Z", checkedAt: at(31) }, at(200), 30), true);
  assert.equal(sessionDueForCheck({ lastSeenAt: "not a date" }, at(500), 30), false);
});

test("the quiet time must be a whole number of minutes in range", () => {
  assert.equal(checkIdleMinutes(undefined), null);
  assert.equal(checkIdleMinutes(30), null);
  assert.match(checkIdleMinutes(2) ?? "", /quiet time/);
  assert.match(checkIdleMinutes(10.5) ?? "", /quiet time/);
  assert.match(checkIdleMinutes(5000) ?? "", /quiet time/);
});
