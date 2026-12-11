import { v } from "convex/values";

/** What a custom chart measures. Every metric is read from the same trace stats and time buckets. */
export const WIDGET_METRICS = ["runs", "failed_runs", "failure_rate", "cost", "cost_per_run", "tokens", "p50_time", "p95_time"] as const;
/** How a custom chart is drawn. */
export const WIDGET_VIEWS = ["number", "line", "bars"] as const;
/** Trace fields a custom chart can be narrowed to. Each one is a filter the trace list already understands. */
export const WIDGET_FILTER_KEYS = ["traceName", "environment", "endUserId", "modelId", "toolName", "release", "tag", "status"] as const;

export type WidgetMetric = (typeof WIDGET_METRICS)[number];
export type WidgetView = (typeof WIDGET_VIEWS)[number];
export type WidgetFilterKey = (typeof WIDGET_FILTER_KEYS)[number];
export type WidgetConfig = { title: string; metric: WidgetMetric; view: WidgetView; filters?: Array<{ key: WidgetFilterKey; value: string }> };
export type WidgetLayout = { x: number; y: number; w: number; h: number };

export const GRID_COLUMNS = 12;
export const MAX_WIDGETS = 40;
const MAX_FILTERS = 6;
const MAX_ROWS = 400;

export const widgetConfigValidator = v.object({
  title: v.string(),
  metric: v.string(),
  view: v.string(),
  filters: v.optional(v.array(v.object({ key: v.string(), value: v.string() }))),
});
export const widgetLayoutValidator = v.object({ x: v.number(), y: v.number(), w: v.number(), h: v.number() });

const oneOf = <T extends string>(list: readonly T[], value: string): value is T => (list as readonly string[]).includes(value);

/** Trims and checks a custom chart's settings; throws a message the board can show as is. */
export function cleanWidgetConfig(config: { title: string; metric: string; view: string; filters?: Array<{ key: string; value: string }> }): WidgetConfig {
  const title = config.title.trim().slice(0, 80);
  if (!title) throw new Error("Give the chart a name");
  if (!oneOf(WIDGET_METRICS, config.metric)) throw new Error("Pick what the chart measures");
  if (!oneOf(WIDGET_VIEWS, config.view)) throw new Error("Pick how the chart is drawn");
  const filters: NonNullable<WidgetConfig["filters"]> = [];
  for (const filter of config.filters ?? []) {
    const value = filter.value.trim().slice(0, 200);
    if (!oneOf(WIDGET_FILTER_KEYS, filter.key)) throw new Error("That filter is not supported");
    if (filter.key === "status" && value !== "error" && value !== "healthy") throw new Error("Status must be failed or healthy runs");
    if (value && !filters.some((f) => f.key === filter.key && f.value === value)) filters.push({ key: filter.key, value });
  }
  if (filters.length > MAX_FILTERS) throw new Error(`A chart can have at most ${MAX_FILTERS} filters`);
  return { title, metric: config.metric, view: config.view, ...(filters.length ? { filters } : {}) };
}

/** Snaps a tile to whole grid cells inside the 12-column board; throws on numbers that are not finite. */
export function cleanWidgetLayout(layout: WidgetLayout): WidgetLayout {
  if (![layout.x, layout.y, layout.w, layout.h].every(Number.isFinite)) throw new Error("That layout is not valid");
  const w = Math.min(GRID_COLUMNS, Math.max(2, Math.round(layout.w)));
  return {
    w,
    x: Math.min(GRID_COLUMNS - w, Math.max(0, Math.round(layout.x))),
    y: Math.min(MAX_ROWS, Math.max(0, Math.round(layout.y))),
    h: Math.min(16, Math.max(3, Math.round(layout.h))),
  };
}
