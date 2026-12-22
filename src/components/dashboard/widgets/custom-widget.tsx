"use client";

import { useEffect, useState } from "react";
import { WIDGET_METRICS, WIDGET_VIEWS, type WidgetConfig, type WidgetFilterKey } from "../../../../convex/dashboardWidgetConfig";
import { customQuery, describeConfig, FILTERS, METRICS, VIEWS } from "@/lib/custom-widget";
import { Columns, Lines } from "./widget-charts";
import { pickTraces, usePeriods, useRemote, type Remote, type TracesData } from "./widget-data";

const field = "h-8 w-full border border-[#2C333D] bg-[#0B0D10] px-2.5 font-mono text-xs text-[#E6E9EE] placeholder:text-[#6B7380] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#F4D44D]";
const label = "font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B93A1]";

/** Trace stats for one chart. A chart without filters reuses the board's request; one with filters asks for its own. */
function useChartData(projectId: string, days: number, refresh: number, config: WidgetConfig, board: Remote<TracesData>) {
  const [to] = useState(() => Date.now());
  const own = Boolean(config.filters?.length);
  const url = own ? `/api/projects/${encodeURIComponent(projectId)}/traces?${customQuery(to - days * 86_400_000, to + refresh, config.filters)}` : null;
  const mine = useRemote<TracesData>(url, pickTraces);
  return own ? mine : board;
}

/** A chart the user built: one number with a small trend, a line, or bars, over the board's time range. */
export function CustomWidgetBody({ projectId, days, refresh, config, board }: { projectId: string; days: number; refresh: number; config: WidgetConfig; board: Remote<TracesData> }) {
  const remote = useChartData(projectId, days, refresh, config, board);
  if (remote.state === "loading") return <div role="status" aria-label="Loading" className="grid gap-2"><div className="h-6 w-24 animate-pulse bg-[#11151A]" /><div className="h-24 animate-pulse bg-[#11151A]" /></div>;
  if (remote.state === "error") return <p role="alert" className="text-xs leading-5 text-[#FF8A8A]">{remote.message}</p>;
  return <Chart data={remote.data} config={config} />;
}

function Chart({ data, config }: { data: TracesData; config: WidgetConfig }) {
  const { stats } = data;
  const periods = usePeriods(data);
  const metric = METRICS[config.metric];
  const total = metric.total(stats);
  if (!stats.traces) return <p className="py-6 text-center text-xs text-[#6B7380]">No matching runs in this period.</p>;
  const points = periods.map((period) => ({ label: period.label, title: period.title, unknown: period.unknown, value: period.unknown ? null : metric.bucket(period) }));
  const headline = <div className="mb-2 flex items-baseline gap-2"><span className={`font-mono ${config.view === "number" ? "text-4xl" : "text-2xl"}`}>{total === null ? "–" : metric.format(total)}</span><span className="text-[11px] text-[#8B93A1]">{metric.unit}</span></div>;
  if (config.view === "line") return <>{headline}<Lines label={config.title} format={metric.format} aLabel={metric.label} points={points.map((point) => ({ label: point.label, title: point.title, unknown: point.unknown, a: point.value, b: null }))} /></>;
  if (config.view === "bars") return <>{headline}<Columns label={config.title} format={metric.format} points={points} /></>;
  const max = Math.max(...points.map((point) => point.value ?? 0), 1e-9);
  return (
    <>{headline}
      <div aria-hidden className="mt-3 flex h-8 items-end gap-px">{points.map(({ value, unknown }, index) => unknown
        ? <span key={index} data-not-kept className="h-full min-w-px flex-1 bg-[#1A1F26]" />
        : <span key={index} className="min-w-px flex-1 bg-[#F4D44D]/70" style={{ height: value === null ? 0 : `${Math.max(4, (value / max) * 100)}%` }} />)}</div>
    </>
  );
}

export { describeConfig };

const BLANK: WidgetConfig = { title: "", metric: "runs", view: "line" };

/** The "make your own chart" form: what to measure, how to draw it, which runs to count, with a live preview. */
export function ChartBuilder({ projectId, days, refresh, board, initial, busy, onSave, onCancel }: {
  projectId: string; days: number; refresh: number; board: Remote<TracesData>; initial?: WidgetConfig; busy: boolean;
  onSave: (config: WidgetConfig) => void; onCancel: () => void;
}) {
  const [config, setConfig] = useState<WidgetConfig>(initial ?? BLANK);
  const [to] = useState(() => Date.now());
  const options = useRemote<{ facets: Record<string, Array<{ value: string }> | undefined> | null }>(`/api/projects/${encodeURIComponent(projectId)}/traces?${customQuery(to - days * 86_400_000, to)}&facets=1`, (body) => ({ facets: body.facets as never }));
  const facets = options.state === "ready" ? options.data.facets ?? {} : {};
  const value = (key: WidgetFilterKey) => config.filters?.find((filter) => filter.key === key)?.value ?? "";
  const setFilter = (key: WidgetFilterKey, next: string) => setConfig((current) => ({ ...current, filters: [...(current.filters ?? []).filter((filter) => filter.key !== key), ...(next ? [{ key, value: next }] : [])] }));
  const title = config.title.trim() || describeConfig(config);
  const preview = { ...config, title };
  // The preview asks the server only once typing pauses, not on every key.
  const [shown, setShown] = useState(preview);
  const previewKey = JSON.stringify(preview);
  useEffect(() => { const timer = setTimeout(() => setShown(JSON.parse(previewKey) as WidgetConfig), 400); return () => clearTimeout(timer); }, [previewKey]);

  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(preview); }} className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-auto p-4">
      <label className="grid gap-1.5"><span className={label}>Name</span><input value={config.title} onChange={(e) => setConfig({ ...config, title: e.target.value })} maxLength={80} placeholder={describeConfig(config)} className={field} /></label>
      <fieldset className="grid gap-1.5"><legend className={`${label} mb-1.5`}>Measure</legend>
        <div className="grid grid-cols-2 gap-1">{WIDGET_METRICS.map((metric) => <button key={metric} type="button" aria-pressed={config.metric === metric} onClick={() => setConfig({ ...config, metric })} className={`h-8 border px-2 text-left text-xs ${config.metric === metric ? "border-[#F4D44D] bg-[#14120A] text-[#F4D44D]" : "border-[#262C35] text-[#C9CED6] hover:border-[#3A424E]"}`}>{METRICS[metric].label}</button>)}</div>
      </fieldset>
      <fieldset><legend className={`${label} mb-1.5`}>Show as</legend>
        <div role="radiogroup" className="flex border border-[#2C333D]">{WIDGET_VIEWS.map((view) => <button key={view} type="button" role="radio" aria-checked={config.view === view} onClick={() => setConfig({ ...config, view })} className={`h-8 flex-1 font-mono text-[11px] uppercase tracking-[0.08em] ${config.view === view ? "bg-[#F4D44D] font-medium text-[#090909]" : "text-[#C9CED6] hover:text-[#F4D44D]"}`}>{VIEWS[view]}</button>)}</div>
      </fieldset>
      <fieldset className="grid gap-2"><legend className={`${label} mb-1.5`}>Only count runs where</legend>
        <label className="grid grid-cols-[96px_1fr] items-center gap-2 text-xs text-[#C9CED6]">Status<select value={value("status")} onChange={(e) => setFilter("status", e.target.value)} className={field}><option value="">Any</option><option value="error">Failed</option><option value="healthy">Healthy</option></select></label>
        {FILTERS.map(({ key, label: name }) => (
          <label key={key} className="grid grid-cols-[96px_1fr] items-center gap-2 text-xs text-[#C9CED6]">{name}
            <input list={`chart-${key}`} value={value(key)} onChange={(e) => setFilter(key, e.target.value)} maxLength={200} placeholder="Any" className={field} />
            <datalist id={`chart-${key}`}>{(facets[key] ?? []).slice(0, 30).map((option) => <option key={option.value} value={option.value} />)}</datalist>
          </label>
        ))}
      </fieldset>
      <div className="border border-[#1F242C] bg-[#07090B] p-3"><p className={`${label} mb-2`}>Preview · {title}</p><CustomWidgetBody projectId={projectId} days={days} refresh={refresh} config={shown} board={board} /></div>
      <div className="flex gap-2"><button type="submit" disabled={busy} className="h-8 bg-[#F4D44D] px-3 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-[#090909] hover:bg-[#FFF4B5] disabled:opacity-40">{initial ? "Save chart" : "Add to board"}</button><button type="button" onClick={onCancel} className="h-8 border border-[#2C333D] px-3 font-mono text-[11px] uppercase tracking-[0.08em] text-[#C9CED6] hover:border-[#F4D44D] hover:text-[#F4D44D]">Cancel</button></div>
    </form>
  );
}
