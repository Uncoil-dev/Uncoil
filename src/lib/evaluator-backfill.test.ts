import { describe, expect, it } from "vitest";
import { aiChecksLeft, BACKFILL_MAX_RUNS, planBackfill } from "./evaluator-backfill";

describe("planBackfill", () => {
  it("counts only runs the evaluator has not graded and stops at the batch size", () => {
    const plan = planBackfill({ matching: 900, alreadyGraded: 100, isJudge: true, ownKey: true, checksLeft: 0 });
    expect(plan).toMatchObject({ toGrade: BACKFILL_MAX_RUNS, aiChecks: 0, limitedBy: "batch", ownKey: true });
    expect(plan.estimatedCostUsd).toBeGreaterThan(0);
  });

  it("holds an AI judge on Uncoil's key to the checks the plan has left", () => {
    const plan = planBackfill({ matching: 120, alreadyGraded: 0, isJudge: true, ownKey: false, checksLeft: 35 });
    expect(plan).toMatchObject({ toGrade: 35, aiChecks: 35, limitedBy: "ai_checks" });
  });

  it("charges nothing for a code rule, whatever the plan has left", () => {
    const plan = planBackfill({ matching: 50, alreadyGraded: 10, isJudge: false, ownKey: false, checksLeft: 0 });
    expect(plan).toMatchObject({ toGrade: 40, aiChecks: 0, estimatedCostUsd: 0, limitedBy: "none" });
  });
});

describe("aiChecksLeft", () => {
  it("is zero while the month's AI budget is used up, with or without top-ups", () => {
    expect(aiChecksLeft({ dailyLimit: 50, usedToday: 20, monthlyLimit: null, usedThisMonth: 0, topupChecksLeft: 5, aiPaused: "everyone" })).toBe(0);
    expect(aiChecksLeft({ dailyLimit: null, usedToday: 0, monthlyLimit: 2000, usedThisMonth: 10, topupChecksLeft: 5, aiPaused: "everyone" })).toBe(0);
  });

  it("adds top-ups to the Free daily allowance and to the paid monthly one", () => {
    expect(aiChecksLeft({ dailyLimit: 50, usedToday: 20, monthlyLimit: null, usedThisMonth: 0, topupChecksLeft: 5, aiPaused: false })).toBe(35);
    expect(aiChecksLeft({ dailyLimit: null, usedToday: 0, monthlyLimit: 2000, usedThisMonth: 1990, topupChecksLeft: 0, aiPaused: false })).toBe(10);
    expect(aiChecksLeft({ dailyLimit: null, usedToday: 0, monthlyLimit: null, usedThisMonth: 0, topupChecksLeft: 0, aiPaused: false })).toBeNull();
  });
});
