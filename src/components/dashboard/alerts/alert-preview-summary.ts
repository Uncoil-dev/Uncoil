export type AlertPreview = { runs: number; fires: number; peak: number; from: number; truncated: boolean; series: number[] };

/** The sentence under the new-rule preview. Separates "no runs" from "never over the limit" and "would have gone off". */
export function previewSummary(preview: AlertPreview, rule: { metric: string; threshold: number; minRuns?: number; environment?: string }, formatDate: (ms: number) => string) {
  if (preview.series.length === 0) return "Too many runs to preview: the newest 2,000 do not reach back far enough to check this rule.";
  const period = preview.truncated ? `since ${formatDate(preview.from)}` : "in the last 7 days";
  const where = rule.environment ? ` in environment "${rule.environment}"` : "";
  const note = preview.truncated ? " Only the newest 2,000 runs are checked, so this is less than 7 days." : "";
  const times = `This rule would have gone off ${preview.fires} ${preview.fires === 1 ? "time" : "times"} ${period}.`;
  // Silence is exactly what a "no data" rule watches for, so say both that there were none and what it would have done.
  if (preview.runs === 0 && rule.metric === "minutes_without_runs") return `No runs${where} ${period}. ${times}${note}`;
  if (preview.runs === 0 && preview.fires === 0) return `No runs${where} ${period}, so there is nothing to preview yet.${note}`;
  if (preview.fires > 0) return `${times}${note}`;
  const why = preview.peak > rule.threshold && rule.minRuns
    ? `It went over the limit, but never with at least ${rule.minRuns} runs in the window`
    : `There were runs${where}, but the limit was never crossed`;
  return `${why}, so this rule would not have gone off ${period}.${note}`;
}
