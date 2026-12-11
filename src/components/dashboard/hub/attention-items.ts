export type AttentionKind = "failure" | "cost" | "slow" | "other";

export function attentionKind(type: string): AttentionKind {
  if (type === "run_failed" || type === "error") return "failure";
  if (type === "cost_exceeded") return "cost";
  if (type === "duration_exceeded") return "slow";
  return "other";
}

export const ATTENTION_LABEL: Record<AttentionKind, string> = {
  failure: "Failed run",
  cost: "Cost spike",
  slow: "Slow run",
  other: "Alert",
};

/** Link to the exact run an alert is about. */
export function attentionHref(projectId: string, runId: string): string {
  return `/dashboard/${projectId}/runs/${encodeURIComponent(runId)}`;
}
