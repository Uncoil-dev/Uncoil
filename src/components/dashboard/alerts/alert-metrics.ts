export type Metric = "failed_runs" | "failed_steps" | "cost_usd" | "slow_p95_seconds" | "minutes_without_runs" | "max_steps_per_run" | "failed_runs_change_pct" | "cost_change_pct" | "flagged_runs";

type MetricConfig = {
  title: string;
  hint: string;
  sentence: string;
  unit: string;
  defaultLimit: number;
  /** Metrics that always look at a fixed window hide the hour/day choice. */
  fixedWindow?: number;
  defaultName: (windowMinutes: number) => string;
  format: (value: number) => string;
  condition: (threshold: number, windowMinutes: number) => string;
};

const per = (windowMinutes: number) => (windowMinutes >= 1440 ? "day" : "hour");

export const METRICS: Record<Metric, MetricConfig> = {
  failed_runs: {
    title: "Failures", hint: "runs that failed or died midway", sentence: "failed runs", unit: "runs", defaultLimit: 5,
    defaultName: (w) => `Failed runs per ${per(w)}`,
    format: (value) => String(value),
    condition: (t, w) => `> ${t} / ${per(w)}`,
  },
  failed_steps: {
    title: "Failed steps", hint: "any step errors, even if a retry saved the run", sentence: "failed steps (retried ones too)", unit: "steps", defaultLimit: 0,
    defaultName: (w) => `Failed steps per ${per(w)}`,
    format: (value) => String(value),
    condition: (t, w) => `> ${t} / ${per(w)}`,
  },
  flagged_runs: {
    title: "Wrong answers", hint: "finished runs whose answer looks wrong", sentence: "answers that look wrong", unit: "runs", defaultLimit: 0,
    defaultName: (w) => `Wrong answers per ${per(w)}`,
    format: (value) => String(value),
    condition: (t, w) => `> ${t} / ${per(w)}`,
  },
  cost_usd: {
    title: "Cost", hint: "spend", sentence: "spend", unit: "USD", defaultLimit: 30,
    defaultName: (w) => `Spend per ${per(w)}`,
    format: (value) => (value > 0 && value < 0.01 ? `$${Number(value.toPrecision(2))}` : `$${value.toFixed(2)}`),
    condition: (t, w) => `> $${t} / ${per(w)}`,
  },
  slow_p95_seconds: {
    title: "Speed", hint: "slow runs (p95)", sentence: "the slowest 5% of runs", unit: "seconds", defaultLimit: 20, fixedWindow: 60,
    defaultName: () => "Slow runs (p95)",
    format: (value) => `${value} s`,
    condition: (t) => `> ${t} s`,
  },
  minutes_without_runs: {
    title: "No data", hint: "nothing arrives", sentence: "the time since the last run", unit: "minutes", defaultLimit: 30, fixedWindow: 1440,
    defaultName: () => "No runs received",
    format: (value) => `${value} min`,
    condition: (t) => `> ${t} min quiet`,
  },
  max_steps_per_run: {
    title: "Steps", hint: "a run takes too many steps", sentence: "the longest run, counted in steps", unit: "steps", defaultLimit: 100,
    defaultName: (w) => `Long runs per ${per(w)}`,
    format: (value) => `${value} steps`,
    condition: (t, w) => `> ${t} steps / ${per(w)}`,
  },
  failed_runs_change_pct: {
    title: "Failures vs before", hint: "failures jump compared to the period before", sentence: "how much failed runs grew over the period before", unit: "percent", defaultLimit: 50,
    defaultName: (w) => `Failures up vs last ${per(w)}`,
    format: (value) => `+${value}%`,
    condition: (t, w) => `> +${t}% vs last ${per(w)}`,
  },
  cost_change_pct: {
    title: "Spend vs before", hint: "spend jumps compared to the period before", sentence: "how much spend grew over the period before", unit: "percent", defaultLimit: 50,
    defaultName: (w) => `Spend up vs last ${per(w)}`,
    format: (value) => `+${value}%`,
    condition: (t, w) => `> +${t}% vs last ${per(w)}`,
  },
};

/** Rules about failures, whose messages can carry the error of each run. */
export const sendsErrors = (metric: Metric) => metric.startsWith("failed_");
