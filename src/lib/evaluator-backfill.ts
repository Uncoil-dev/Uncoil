import { estimatedGradeCost } from "../../convex/autoScoring";

/** Most past runs one "run on past runs" click grades; the rest can be done with another click. */
export const BACKFILL_MAX_RUNS = 200;
/** How far back a backfill may look. */
export const BACKFILL_MAX_DAYS = 30;
/** Newest runs inspected to tell which were already graded. */
export const BACKFILL_SCAN_RUNS = 5000;

export type BackfillPlan = {
  matching: number;
  alreadyGraded: number;
  toGrade: number;
  /** AI checks on Uncoil's model key this will use (0 for code rules and projects on their own key). */
  aiChecks: number;
  /** What the provider charges for the AI grades, roughly. Billed to the project's own key when it has one. */
  estimatedCostUsd: number;
  ownKey: boolean;
  /** What stopped the batch short of every ungraded run. */
  limitedBy: "none" | "batch" | "ai_checks";
};

type Summary = { dailyLimit: number | null; usedToday: number; monthlyLimit: number | null; usedThisMonth: number; topupChecksLeft: number; aiPaused: false | "everyone" | "account" };

/** AI checks this project can still spend now: the plan's own checks plus unexpired top-ups. Null means no limit. */
export function aiChecksLeft(summary: Summary): number | null {
  if (summary.aiPaused) return 0;
  if (summary.dailyLimit !== null) return Math.max(0, summary.dailyLimit - summary.usedToday) + summary.topupChecksLeft;
  if (summary.monthlyLimit !== null) return Math.max(0, summary.monthlyLimit - summary.usedThisMonth) + summary.topupChecksLeft;
  return null;
}

/** How many past runs a backfill will grade and what it will cost, from counts alone. */
export function planBackfill(input: { matching: number; alreadyGraded: number; isJudge: boolean; ownKey: boolean; checksLeft: number | null; model?: string }): BackfillPlan {
  const ungraded = Math.max(0, input.matching - input.alreadyGraded);
  const usesOurKey = input.isJudge && !input.ownKey;
  let toGrade = Math.min(ungraded, BACKFILL_MAX_RUNS);
  let limitedBy: BackfillPlan["limitedBy"] = ungraded > toGrade ? "batch" : "none";
  if (usesOurKey && input.checksLeft !== null && input.checksLeft < toGrade) {
    toGrade = input.checksLeft;
    limitedBy = "ai_checks";
  }
  return {
    matching: input.matching,
    alreadyGraded: input.alreadyGraded,
    toGrade,
    aiChecks: usesOurKey ? toGrade : 0,
    estimatedCostUsd: input.isJudge ? toGrade * estimatedGradeCost(input.model) : 0,
    ownKey: input.ownKey,
    limitedBy,
  };
}

export function backfillKey(runId: string, spanId: string, evaluatorId: string, version: number) {
  return `${runId}:${spanId}:${evaluatorId}:${version}`;
}
