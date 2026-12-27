"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { AgentVersions, PromptVersion } from "@/lib/tinybird";
import { loadErrorMessage } from "@/lib/safe-json";
import { CachedFetchError, dashboardCache, isAbortError } from "@/lib/client-cache";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { KEPT_PANEL_MAX_AGE_MS, panelOpenFromStorage } from "./paths-panel";
import { compactNumber, costText, formatDuration, fullTimestamp, relativeTime } from "./format";

type VersionsResponse = { agents: AgentVersions[] };

const OPEN_STORAGE = "uncoil.tracing.versions";
const openListeners = new Set<() => void>();
function readOpen() {
  try { return panelOpenFromStorage(window.localStorage.getItem(OPEN_STORAGE)); } catch { return false; }
}

/** Whether the prompt versions panel is open, remembered per browser (collapsed until opened once). */
export function useVersionsOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore((listener) => { openListeners.add(listener); return () => { openListeners.delete(listener); }; }, readOpen, () => false);
  return [open, (next) => {
    try { window.localStorage.setItem(OPEN_STORAGE, next ? "open" : "closed"); } catch {}
    openListeners.forEach((listener) => listener());
  }];
}

/** Query string for the versions request: the list's filters, without paging or the picked version, with `to` held to the minute so live polls reuse it. */
export function versionsRequest(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  for (const key of ["page", "pageSize", "sort", "dir", "version"]) next.delete(key);
  const to = Number(next.get("to")), from = Number(next.get("from"));
  if (Number.isFinite(to) && Number.isFinite(from)) {
    const rounded = Math.floor(to / 60_000) * 60_000;
    next.set("to", String(rounded)); next.set("from", String(from - (to - rounded)));
  }
  return next.toString();
}

export type Change = { text: string; tone: "better" | "worse" | "same" };

/**
 * How one number moved from the version before a prompt change to the one after. Success is compared in
 * percentage points (higher is better); time and cost as a share of the old value (lower is better). Moves under
 * 1 point or 5% read as "same", and either side without runs has nothing to compare.
 */
export function versionChange(before: PromptVersion, after: PromptVersion, metric: "success" | "duration" | "cost"): Change | null {
  if (!before.runs || !after.runs) return null;
  if (metric === "success") {
    const points = (after.successRate - before.successRate) * 100;
    if (Math.abs(points) < 1) return { text: "same", tone: "same" };
    return { text: `${points > 0 ? "+" : "−"}${Math.abs(points).toFixed(Math.abs(points) < 10 ? 1 : 0)} pts`, tone: points > 0 ? "better" : "worse" };
  }
  const old = metric === "duration" ? before.p50DurationMs : before.avgCostUsd;
  const now = metric === "duration" ? after.p50DurationMs : after.avgCostUsd;
  if (!old || (metric === "cost" && (before.unknownCostSteps || after.unknownCostSteps))) return null;
  const share = (now - old) / old;
  if (Math.abs(share) < 0.05) return { text: "same", tone: "same" };
  return { text: `${share > 0 ? "+" : "−"}${Math.round(Math.abs(share) * 100)}%`, tone: share < 0 ? "better" : "worse" };
}

/** The prompt a step had before the newest change: the latest earlier version that changed that step. */
export function previousPrompt(versions: PromptVersion[], step: string) {
  for (const version of versions.slice(1)) {
    const match = version.prompts.find((prompt) => prompt.step === step);
    if (match) return match;
  }
  return null;
}

const TONE = { better: "text-[#5BE3A0]", worse: "text-[#FF8A8A]", same: "text-[#8B93A1]" } as const;
const pct = (rate: number) => `${Math.round(rate * 100)}%`;

function Metric({ label, before, after, change }: { label: string; before: string; after: string; change: Change | null }) {
  return (
    <span className="min-w-0">
      <span className="block font-mono text-[10px] uppercase tracking-wide text-[#6B7380]">{label}</span>
      <span className="block whitespace-nowrap font-mono text-xs text-[#C9CED6]">
        {before} <span aria-hidden="true" className="text-[#6B7380]">→</span><span className="sr-only">to</span> <span className="text-[#E6E9EE]">{after}</span>
        {change ? <span className={`ml-1.5 ${TONE[change.tone]}`}>{change.text}</span> : null}
      </span>
    </span>
  );
}

/** What the panel holds: written out while it is open, a tooltip while it is closed. */
const PANEL_HINT = "when an agent's prompt changed, and how runs did before and after";

/** The newest prompt change per agent, with how its runs did before and after. Clicking a side filters the list to those runs. */
export function VersionsPanel({ projectId, params, open, defer = false, active, clock, onToggle, onSelect }: {
  projectId: string; params: URLSearchParams; open: boolean; defer?: boolean; active?: string; clock: number;
  onToggle: () => void; onSelect: (agent: string, version: PromptVersion) => void;
}) {
  const scope = useAuthIdentity();
  const url = `/api/projects/${encodeURIComponent(projectId)}/traces/versions?${versionsRequest(params)}`;
  const request = `${scope ?? ""}\n${url}`;
  const [state, setState] = useState<{ key: string; data: VersionsResponse | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!open || defer) return;
    const controller = new AbortController();
    // Always asks the server; an identical request already running (a remount, a re-run effect) is shared.
    dashboardCache.load<VersionsResponse>(scope, url, { signal: controller.signal, validate: (body) => Array.isArray((body as Partial<VersionsResponse> | null)?.agents) })
      .then((body) => setState({ key: request, data: body, error: null }))
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setState({ key: request, data: null, error: error instanceof CachedFetchError ? loadErrorMessage(error.body as { error?: string }, error.status, "Prompt versions") : error instanceof Error ? error.message : "Prompt versions are unavailable right now." });
      });
    return () => controller.abort();
  }, [open, defer, scope, url, request]);
  const loading = open && state?.key !== request;
  const kept = loading ? dashboardCache.peek<VersionsResponse>(scope, url) : undefined;
  const data = (kept && kept.ageMs < KEPT_PANEL_MAX_AGE_MS ? kept.value : undefined) ?? (state?.key === request ? state.data : undefined);
  const changed = data?.agents.filter((agent) => agent.versions.length > 1) ?? [];
  const steady = data?.agents.filter((agent) => agent.versions.length === 1) ?? [];
  const side = (agent: string, version: PromptVersion, label: string) => (
    <button type="button" aria-pressed={active === version.id} disabled={!version.runs} onClick={() => onSelect(agent, version)}
      className={`border px-2 py-0.5 max-sm:min-h-10 font-mono text-[11px] disabled:cursor-not-allowed disabled:opacity-50 ${active === version.id ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8AB4FF] hover:border-[#8AB4FF]"}`}>
      {compactNumber(version.runs)} {label}
    </button>
  );

  return (
    <section aria-label="Prompt versions" aria-busy={loading} className="rounded-lg border border-[#1F242C] bg-[#0E1115]">
      <h2 className="m-0">
        <button type="button" aria-expanded={open} title={open ? undefined : PANEL_HINT} onClick={onToggle} className="flex w-full items-center gap-2 px-3 py-1.5 max-sm:py-3 text-left text-xs text-[#8B93A1] hover:text-white">
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span className="font-medium text-[#E6E9EE]">Prompt versions</span>
          {data ? <span className="font-mono">{changed.length === 1 ? "1 change" : `${changed.length} changes`}</span> : null}
          {open ? <span className="ml-auto hidden sm:inline">{PANEL_HINT}</span> : null}
        </button>
      </h2>
      {!open ? null : !data && (loading || !state) ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">Loading prompt versions…</p>
      ) : !data ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">{state?.error ?? "Prompt versions are unavailable right now."}</p>
      ) : data.agents.length === 0 ? (
        <p className="border-t border-[#1F242C] px-4 py-3 text-xs text-[#8B93A1]">No model steps with a system prompt in this range. Send the prompt as the step&apos;s input to track its versions.</p>
      ) : (
        <div className="max-h-72 overflow-auto border-t border-[#1F242C]">
          {changed.map(({ agent, versions }) => {
            const [after, before] = versions as [PromptVersion, PromptVersion];
            return (
              <div key={agent} className="border-b border-[#171B21] px-3 py-2.5 shadow-[inset_3px_0_0_#F4D44D]">
                <p className="flex flex-wrap items-baseline gap-x-2 text-[13px] text-[#E6E9EE]">
                  <span className="font-mono text-[11px] text-[#8B93A1]">{agent || "unnamed agent"}</span>
                  <span>Prompt changed</span>
                  <time dateTime={after.startedAt} title={fullTimestamp(after.startedAt)} className="font-mono text-[11px] text-[#F4D44D]">{relativeTime(after.startedAt, clock)}</time>
                  {versions.length > 2 ? <span className="font-mono text-[11px] text-[#6B7380]">v{after.number} · {after.number - 1} earlier</span> : null}
                </p>
                <dl className="mt-1.5 grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 font-mono text-[11px]">
                  {after.prompts.map((prompt) => {
                    const was = previousPrompt(versions, prompt.step);
                    return (
                      <div key={`${prompt.step}:${prompt.id}`} className="contents">
                        <dt className="text-[#6B7380]">now</dt>
                        <dd title={`${prompt.step}: ${prompt.preview}`} className="truncate text-[#E6E9EE]"><span className="text-[#6B7380]">{prompt.step} </span>&ldquo;{prompt.preview}&rdquo;</dd>
                        {was ? <><dt className="text-[#6B7380]">was</dt><dd title={was.preview} className="truncate text-[#8B93A1]">&ldquo;{was.preview}&rdquo;</dd></> : null}
                      </div>
                    );
                  })}
                </dl>
                <div className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-2">
                  <Metric label="Success" before={before.runs ? pct(before.successRate) : "–"} after={after.runs ? pct(after.successRate) : "–"} change={versionChange(before, after, "success")} />
                  <Metric label="p50 time" before={before.runs ? formatDuration(before.p50DurationMs) : "–"} after={after.runs ? formatDuration(after.p50DurationMs) : "–"} change={versionChange(before, after, "duration")} />
                  <Metric label="Avg cost" before={before.runs ? costText(before.avgCostUsd, before.unknownCostSteps) : "–"} after={after.runs ? costText(after.avgCostUsd, after.unknownCostSteps) : "–"} change={versionChange(before, after, "cost")} />
                  <span className="flex gap-1.5 sm:ml-auto"><span className="sr-only">Show runs:</span>{side(agent, before, "runs before")}{side(agent, after, "runs after")}</span>
                </div>
              </div>
            );
          })}
          {steady.length ? (
            <p className="px-3 py-2 text-xs text-[#8B93A1]">
              No prompt change in this range: {steady.map((agent, index) => (
                <span key={agent.agent}>{index ? ", " : ""}<button type="button" aria-pressed={active === agent.versions[0]!.id} onClick={() => onSelect(agent.agent, agent.versions[0]!)} className="font-mono text-[11px] text-[#8AB4FF] hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center">{agent.agent || "unnamed agent"}</button></span>
              ))}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
