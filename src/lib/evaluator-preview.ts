import { estimatedGradeCost, MAX_DAILY_LIMIT, type RuleTrigger } from "../../convex/autoScoring";

/** The few fields of a recent run that decide whether an evaluator rule would look at it. */
export type PreviewRun = { runId: string; modelId: string; errorCount: number; spanCount: number; inputPreview: string; outputPreview: string };

export const PREVIEW_RUN_COUNT = 5;
export const PREVIEW_DAYS = 7;

/** The newest runs the rule would grade: failed-only rules keep runs with an error, a model filter keeps runs that used it. */
export function pickPreviewRuns<T extends PreviewRun>(runs: T[], trigger: RuleTrigger | undefined, count = PREVIEW_RUN_COUNT): T[] {
  const needle = trigger?.modelContains?.trim().toLowerCase();
  return runs.filter((run) => (trigger?.when !== "failed" || run.errorCount > 0) && (!needle || run.modelId.toLowerCase().includes(needle))).slice(0, count);
}

export type VolumeEstimate = { gradesPerWeek: number; costPerWeekUsd: number; capped: boolean };

/**
 * Rough weekly volume and cost of saving the rule as it is now. `weeklyRuns` is how many runs the project had in the last
 * week (with a model filter, only those that used it); `recent` is a sample of runs used for the average steps per run.
 * Failed-only rules count one grade per failed run, so they can be higher. Code rules and the project's own key cost nothing.
 */
export function estimateWeekly(input: { weeklyRuns: number; recent: PreviewRun[]; trigger: RuleTrigger | undefined; sampleRate: number; judge: boolean; model?: string; wholeRun?: boolean; ownKey?: boolean }): VolumeEstimate {
  const { weeklyRuns, recent, trigger, judge } = input;
  const steps = recent.length ? recent.reduce((sum, run) => sum + Math.max(run.spanCount, 1), 0) / recent.length : 1;
  const candidates = weeklyRuns * (trigger?.when === "every" || !trigger ? steps : 1);
  const sampled = candidates * Math.min(Math.max(input.sampleRate, 0), 1);
  const cap = trigger?.dailyLimit ? Math.min(trigger.dailyLimit, MAX_DAILY_LIMIT) * 7 : Infinity;
  const gradesPerWeek = Math.round(Math.min(sampled, cap));
  return { gradesPerWeek, capped: sampled > cap, costPerWeekUsd: judge && !input.ownKey ? gradesPerWeek * estimatedGradeCost(input.model, input.wholeRun) : 0 };
}
