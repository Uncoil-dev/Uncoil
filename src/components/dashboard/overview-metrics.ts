/** Caption under the overview Spend tile: the window the figure covers, or its source when analytics are unavailable. */
export function spendDetail(rangeDays: number, fromSavedSummary: boolean) {
  return fromSavedSummary ? "Saved summary" : `Last ${rangeDays} days`;
}

export function buildLaunchPlan(
  projectId: string,
  state: {
    hasRuns: boolean;
    hasSpend: boolean;
    hasEvaluation: boolean;
    hasAlerts: boolean;
    tracingHref: string;
  },
) {
  return [
    { label: "Capture a first trace", complete: state.hasRuns, href: state.tracingHref },
    { label: "Review runtime cost", complete: state.hasSpend, href: `/dashboard/${projectId}/costs` },
    { label: "Add an evaluation", complete: state.hasEvaluation, href: `/dashboard/${projectId}/evaluators` },
    { label: "Set alert coverage", complete: state.hasAlerts, href: `/dashboard/${projectId}/alerts` },
  ];
}
