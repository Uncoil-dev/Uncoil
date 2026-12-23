import { tracingHref } from "./tracing-href";

/** The runs an alert rule looked at, for rules whose metric has no single run to open. A rule looks back a day at most. */
export function alertRunsLink(projectId: string, rule: { metric: string; environment?: string }): { label: string; href: string } {
  const open = (label: string, filters: Record<string, string> = {}) => ({ label, href: tracingHref(projectId, 1, { ...filters, environment: rule.environment ?? "all" }) });
  switch (rule.metric) {
    case "failed_runs":
    case "failed_runs_change_pct": return open("Open the failed runs", { failedOnly: "1" });
    case "failed_steps": return open("Open the runs with errors", { status: "error" });
    case "flagged_runs": return { label: "Open the flagged runs", href: `/dashboard/${projectId}/failures?range=24h` };
    case "cost_budget": return { label: "See the spend", href: `/dashboard/${projectId}/costs` };
    case "cost_usd":
    case "cost_change_pct": return open("Open the costliest runs", { sort: "cost", dir: "desc" });
    case "slow_p95_seconds": return open("Open the slowest runs", { sort: "latency", dir: "desc" });
    case "max_steps_per_run": return open("Open the longest runs", { sort: "steps", dir: "desc" });
    default: return open("Open Tracing");
  }
}
