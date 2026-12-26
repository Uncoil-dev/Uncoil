/** Link to the exact run an alert is about. */
export function attentionHref(projectId: string, runId: string): string {
  return `/dashboard/${projectId}/runs/${encodeURIComponent(runId)}`;
}
