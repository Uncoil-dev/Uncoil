// Rule, budget, evaluation monitor and hand-made alerts store a made-up id ("rule:<id>:<time>") instead of a run id.
const SYNTHETIC_RUN_ID = /^(rule|budget|eval-monitor[\w-]*|manual(-alert)?):/;

/** Whether an alert is about one run, so a link can open that run. */
export const isRunAlert = (runId: string) => !SYNTHETIC_RUN_ID.test(runId);

/** Where the link in an alert message goes: the run, or the traces of the hour before an alert that has no run. */
export function alertPath(projectId: string, runId: string, now: number) {
  const base = `/dashboard/${projectId}`;
  return isRunAlert(runId) ? `${base}/runs/${runId}` : `${base}/tracing?from=${now - 60 * 60_000}&to=${now}`;
}
