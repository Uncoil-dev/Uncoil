import type { WidgetConfig, WidgetFilterKey, WidgetMetric, WidgetView } from "../../convex/dashboardWidgetConfig";
import { compactCost, compactNumber, duration, errorShare } from "./widget-utils";

type Stats = { traces: number; errors: number; p50DurationMs: number; p95DurationMs: number; totalCostUsd: number; unknownCostSteps?: number; inputTokens: number; outputTokens: number };
type Bucket = { traces: number; errors: number; costUsd: number; tokens: number; p50DurationMs: number | null; p95DurationMs: number | null };
const percent = (value: number) => `${(value * 100).toFixed(value < 0.1 && value > 0 ? 1 : 0)}%`;

/** Each metric: its name, how to print it, the total over the whole range and the value of one time bucket (null = no runs then). */
export const METRICS: Record<WidgetMetric, { label: string; unit: string; format: (value: number) => string; total: (stats: Stats) => number | null; bucket: (bucket: Bucket) => number | null }> = {
  runs: { label: "Runs", unit: "runs", format: compactNumber, total: (s) => s.traces, bucket: (b) => b.traces },
  failed_runs: { label: "Failed runs", unit: "failed runs", format: compactNumber, total: (s) => s.errors, bucket: (b) => b.errors },
  failure_rate: { label: "Failure rate", unit: "of runs failed", format: percent, total: (s) => errorShare(s.traces, s.errors), bucket: (b) => errorShare(b.traces, b.errors) },
  cost: { label: "Spend", unit: "spent", format: compactCost, total: (s) => s.totalCostUsd, bucket: (b) => b.costUsd },
  cost_per_run: { label: "Cost per run", unit: "per run", format: compactCost, total: (s) => (s.traces ? s.totalCostUsd / s.traces : null), bucket: (b) => (b.traces ? b.costUsd / b.traces : null) },
  tokens: { label: "Tokens", unit: "tokens", format: compactNumber, total: (s) => s.inputTokens + s.outputTokens, bucket: (b) => b.tokens },
  p50_time: { label: "Typical run time", unit: "typical run", format: duration, total: (s) => (s.traces ? s.p50DurationMs : null), bucket: (b) => b.p50DurationMs },
  p95_time: { label: "Slowest 5% run time", unit: "slowest 5%", format: duration, total: (s) => (s.traces ? s.p95DurationMs : null), bucket: (b) => b.p95DurationMs },
};

export const VIEWS: Record<WidgetView, string> = { number: "Number", line: "Line", bars: "Bars" };

/** Filters the builder offers, in the words the trace list uses. */
export const FILTERS: Array<{ key: Exclude<WidgetFilterKey, "status">; label: string }> = [
  { key: "traceName", label: "Agent" },
  { key: "environment", label: "Environment" },
  { key: "endUserId", label: "User" },
  { key: "modelId", label: "Model" },
  { key: "toolName", label: "Tool" },
  { key: "release", label: "Release" },
  { key: "tag", label: "Tag" },
];

/** Query string for the trace route: the time window plus the chart's filters (several values of one field match any of them). */
export function customQuery(from: number, to: number, filters: WidgetConfig["filters"] = []) {
  const query = new URLSearchParams({ from: String(from), to: String(to), pageSize: "1" });
  const grouped = new Map<string, string[]>();
  for (const { key, value } of filters) grouped.set(key, [...(grouped.get(key) ?? []), value]);
  for (const [key, values] of grouped) query.set(key, key === "status" ? values[0] : values.map(encodeURIComponent).join(","));
  return query.toString();
}

/** One line under a custom chart's name: what it counts and for which runs. */
export function describeConfig(config: WidgetConfig) {
  const parts = (config.filters ?? []).map(({ key, value }) => (key === "status" ? (value === "error" ? "failed runs" : "healthy runs") : `${FILTERS.find((f) => f.key === key)?.label.toLowerCase() ?? key} ${value}`));
  return [METRICS[config.metric].label, ...parts].join(" · ");
}
