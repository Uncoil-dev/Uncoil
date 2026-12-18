// Kept apart from fix-check.ts so client components can name a cohort without importing the ClickHouse client.

/**
 * Where the before and after runs were compared: one environment, trace name and step (its tool and its model, each
 * when the step has one). Empty text means the runs sent none. `others` counts other setups with this error that were not checked.
 */
export type FixCohort = { environment: string; traceName: string; toolName: string; modelId: string; others: number };

/** The step as one phrase: both its tool and its model when it has both. */
export function fixStepLabel({ toolName, modelId }: Pick<FixCohort, "toolName" | "modelId">) {
  return toolName && modelId ? `${toolName} (${modelId})` : toolName || modelId || "no tool or model";
}

/** One line naming the cohort a fix check compared, such as "Checked prod · agent · search.", or null without one. */
export function fixCohortLabel({ cohort }: { cohort?: FixCohort }) {
  if (!cohort) return null;
  const parts = [cohort.environment || "no environment", cohort.traceName || "unnamed trace", fixStepLabel(cohort)];
  const others = cohort.others > 0 ? ` Also seen in ${cohort.others} other ${cohort.others === 1 ? "setup" : "setups"}, not checked.` : "";
  return `Checked ${parts.join(" · ")}.${others}`;
}
