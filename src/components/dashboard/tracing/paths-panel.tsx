"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { AgentPath } from "@/lib/tinybird";
import { loadErrorMessage } from "@/lib/safe-json";
import { CachedFetchError, dashboardCache, isAbortError } from "@/lib/client-cache";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { stepLabel } from "./agent-map";
import { compactNumber, costText, formatDuration } from "./format";
import { TypeIcon } from "./trace-views";

export type AgentPaths = { totalPaths: number; totalRuns: number; paths: AgentPath[] };

const OPEN_STORAGE = "uncoil.tracing.paths";
/** A kept answer older than this is too far behind to paint while the fresh one loads. */
export const KEPT_PANEL_MAX_AGE_MS = 10 * 60_000;
const openListeners = new Set<() => void>();
/** A summary panel starts collapsed so the trace list is first; only a stored "open" choice opens it. */
export function panelOpenFromStorage(stored: string | null) {
  return stored === "open";
}
function readOpen() {
  try { return panelOpenFromStorage(window.localStorage.getItem(OPEN_STORAGE)); } catch { return false; }
}

/** Whether the paths panel is open, remembered per browser (collapsed until opened once). */
export function usePathsOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore((listener) => { openListeners.add(listener); return () => { openListeners.delete(listener); }; }, readOpen, () => false);
  return [open, (next) => {
    try { window.localStorage.setItem(OPEN_STORAGE, next ? "open" : "closed"); } catch {}
    openListeners.forEach((listener) => listener());
  }];
}

/** Steps shown in a row before the rest fold into "+N". */
const SHOWN_STEPS = 6;

/** "search_docs → claude-sonnet-5-6 → send_email", for the filter chip and the row's tooltip. */
export function pathLabel(path: Pick<AgentPath, "steps" | "truncated">) {
  return `${path.steps.map(stepLabel).join(" → ")}${path.truncated ? " → …" : ""}`;
}

export function successTone(rate: number) {
  return rate >= 0.95 ? "text-[#5BE3A0]" : rate < 0.8 ? "text-[#FF8A8A]" : "text-[#E6E9EE]";
}

/** Whole percent, with one decimal near the ends so 99.9% never reads as 100% and 0.4% never as 0%. */
export const percent = (value: number) => `${value === 1 || value === 0 ? value * 100 : value >= 0.99 || value < 0.1 ? (value * 100).toFixed(1) : Math.round(value * 100)}%`;

/** Query string for the paths request: the list's filters, without paging or the picked path, with `to` held to the minute so live polls reuse it. */
export function pathsRequest(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  for (const key of ["page", "pageSize", "sort", "dir", "path"]) next.delete(key);
  const to = Number(next.get("to")), from = Number(next.get("from"));
  if (Number.isFinite(to) && Number.isFinite(from)) {
    const rounded = Math.floor(to / 60_000) * 60_000;
    next.set("to", String(rounded)); next.set("from", String(from - (to - rounded)));
  }
  return next.toString();
}

/** What the panel holds: written out while it is open, a tooltip while it is closed. */
const PANEL_HINT = "the steps each run took, in order · click to filter";

/** The most common step paths through the runs matching the filters. Clicking one filters the list to its runs. */
export function PathsPanel({ projectId, params, open, defer = false, active, onToggle, onSelect }: {
  projectId: string; params: URLSearchParams; open: boolean; defer?: boolean; active?: string;
  onToggle: () => void; onSelect: (path: AgentPath) => void;
}) {
  const scope = useAuthIdentity();
  const url = `/api/projects/${encodeURIComponent(projectId)}/traces/paths?${pathsRequest(params)}`;
  const request = `${scope ?? ""}\n${url}`;
  const [state, setState] = useState<{ key: string; data: AgentPaths | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!open || defer) return;
    const controller = new AbortController();
    // Always asks the server; an identical request already running (a remount, a re-run effect) is shared.
    dashboardCache.load<AgentPaths>(scope, url, { signal: controller.signal, validate: (body) => Array.isArray((body as Partial<AgentPaths> | null)?.paths) })
      .then((body) => setState({ key: request, data: body, error: null }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setState({ key: request, data: null, error: error instanceof CachedFetchError ? loadErrorMessage(error.body as { error?: string }, error.status, "Paths") : error instanceof Error ? error.message : "Paths are unavailable right now." });
      });
    return () => controller.abort();
  }, [open, defer, scope, url, request]);
  const loading = open && state?.key !== request;
  const kept = loading ? dashboardCache.peek<AgentPaths>(scope, url) : undefined;
  const data = (kept && kept.ageMs < KEPT_PANEL_MAX_AGE_MS ? kept.value : undefined) ?? (state?.key === request ? state.data : undefined);

  return (
    <section aria-label="Common paths" aria-busy={loading} className="rounded-lg border border-[#1F242C] bg-[#0E1115]">
      <h2 className="m-0">
        <button type="button" aria-expanded={open} title={open ? undefined : PANEL_HINT} onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-1.5 max-sm:py-3 text-left text-xs text-[#8B93A1] hover:text-white">
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span className="font-medium text-[#E6E9EE]">Common paths</span>
          {data ? <span className="font-mono">{data.totalPaths > data.paths.length ? `top ${data.paths.length} of ${compactNumber(data.totalPaths)}` : compactNumber(data.totalPaths)}</span> : null}
          {open ? <span className="ml-auto hidden sm:inline">{PANEL_HINT}</span> : null}
        </button>
      </h2>
      {!open ? null : !data && (loading || !state) ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">Loading paths…</p>
      ) : !data ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">{state?.error ?? "Paths are unavailable right now."}</p>
      ) : data.paths.length === 0 ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">No runs with steps match this range and these filters.</p>
      ) : (
        <div className="max-h-60 overflow-auto border-t border-[#1F242C]">
          <div className="grid grid-cols-[2rem_minmax(0,1fr)] sm:min-w-[760px] sm:grid-cols-[2.5rem_minmax(0,1fr)_4rem_4.5rem_4.5rem_8rem_5rem] items-center">
            <div role="presentation" className="contents font-mono text-[10px] uppercase tracking-wide text-[#6B7380]">
              <span className="px-3 py-1">#</span><span className="py-1">Path</span><span className="hidden py-1 text-right sm:block">Runs</span><span className="hidden py-1 text-right sm:block">Share</span>
              <span className="hidden py-1 text-right sm:block">Success</span><span className="hidden py-1 text-right sm:block">p50 / p95</span><span className="hidden py-1 pr-3 text-right sm:block">Avg cost</span>
            </div>
            {data.paths.map((path, index) => {
              const selected = active === path.id;
              const hidden = path.steps.length - SHOWN_STEPS;
              return (
                <button key={path.id} type="button" aria-pressed={selected} onClick={() => onSelect(path)} title={`${path.agent}: ${pathLabel(path)}`}
                  className={`col-span-full grid grid-cols-subgrid items-center border-t border-[#171B21] py-1.5 text-left ${selected ? "bg-[#161B22] shadow-[inset_3px_0_0_#F4D44D]" : "hover:bg-[#12161C]"}`}>
                  <span className="px-3 font-mono text-[11px] text-[#6B7380]">{index + 1}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-mono text-[11px] text-[#8B93A1]">{path.agent || "unnamed agent"}</span>
                    <span className="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap text-[13px] text-[#E6E9EE]">
                      {path.steps.slice(0, SHOWN_STEPS).map((step, at) => (
                        <span key={`${step}-${at}`} className="flex shrink-0 items-center gap-1">
                          {at > 0 ? <span aria-hidden="true" className="px-0.5 text-[#6B7380]">›</span> : null}
                          <TypeIcon type={step.split(":")[0] ?? ""} size={12} />
                          <span>{stepLabel(step)}</span>
                        </span>
                      ))}
                      {hidden > 0 ? <span className="shrink-0 font-mono text-[11px] text-[#8B93A1]">+{hidden}{path.truncated ? "+" : ""} more</span> : path.truncated ? <span className="shrink-0 text-[#8B93A1]">…</span> : null}
                    </span>
                    <span className="block pr-3 font-mono text-[11px] text-[#8B93A1] sm:hidden">
                      {compactNumber(path.runs)} runs · {percent(path.share)} · <span className={successTone(path.successRate)}>{percent(path.successRate)} ok</span> · {formatDuration(path.p50DurationMs)} · {costText(path.avgCostUsd, path.unknownCostSteps)}
                    </span>
                    <span aria-hidden="true" className="mt-1 mr-3 block h-[3px] bg-[#1F242C]"><span className="block h-full bg-[#F4D44D]" style={{ width: `${Math.max(1, path.share * 100)}%` }} /></span>
                  </span>
                  <span className="text-right font-mono text-xs text-[#E6E9EE] hidden sm:block">{compactNumber(path.runs)}</span>
                  <span className="text-right font-mono text-xs text-[#C9CED6] hidden sm:block">{percent(path.share)}</span>
                  <span className={`hidden text-right font-mono text-xs sm:block ${successTone(path.successRate)}`}>{percent(path.successRate)}</span>
                  <span className="text-right font-mono text-xs text-[#C9CED6] hidden sm:block">{formatDuration(path.p50DurationMs)} / {formatDuration(path.p95DurationMs)}</span>
                  <span className="pr-3 text-right font-mono text-xs text-[#C9CED6] hidden sm:block">{costText(path.avgCostUsd, path.unknownCostSteps)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
