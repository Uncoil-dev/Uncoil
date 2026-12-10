"use client";

import { useEffect, useState } from "react";

export type MeaningHit = { runId: string; input: string; hasError: boolean; score: number };
export type MeaningState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; results: MeaningHit[]; searched: number; costUsd: number; limit: number };

/** Text that can be searched by meaning: plain words (at least two), with no `field:value` filters in it. */
export function meaningQuery(text: string) {
  const value = text.replace(/\s+/g, " ").trim();
  if (value.split(" ").length < 2 || /(^|\s)-?[a-z]+:/i.test(value) || value.length > 300) return null;
  return value;
}

/** Runs one search by meaning for the given text and filters. The parent keys it by both, so a new search remounts it. */
export function MeaningResults({ projectId, query, params, onOpen, onClose }: {
  projectId: string; query: string; params: string; onOpen: (runId: string) => void; onClose: () => void;
}) {
  const [state, setState] = useState<MeaningState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    const search = new URLSearchParams(params);
    search.delete("q");
    search.set("meaning", query);
    fetch(`/api/projects/${encodeURIComponent(projectId)}/search/meaning?${search}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) setState({ status: "error", message: body.error ?? "Search by meaning is unavailable right now." });
        else setState({ status: "done", results: body.results ?? [], searched: body.searched ?? 0, costUsd: body.costUsd ?? 0, limit: body.limit ?? 0 });
      })
      .catch((error) => { if (error?.name !== "AbortError") setState({ status: "error", message: "Search by meaning is unavailable right now." }); });
    return () => controller.abort();
  }, [projectId, query, params]);
  return <MeaningResultsView query={query} state={state} onOpen={onOpen} onClose={onClose} />;
}

export function MeaningResultsView({ query, state, onOpen, onClose }: { query: string; state: MeaningState; onOpen: (runId: string) => void; onClose: () => void }) {
  return (
    <section aria-label="Traces closest in meaning" aria-busy={state.status === "loading"} className="mx-4 mt-3 rounded-md border border-[#262C35] bg-[#111418]">
      <header className="flex items-center gap-2 border-b border-[#1F242C] px-3 py-2">
        <span aria-hidden="true" className="font-mono text-[#F4D44D]">≈</span>
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium">Closest in meaning to <span className="text-[#F4D44D]">“{query}”</span></h2>
        {state.status === "done" ? <span className="hidden font-mono text-[10px] text-[#6B7380] sm:block">{state.searched} newest traces compared{state.costUsd > 0 ? ` · $${state.costUsd.toFixed(4)}` : ""}</span> : null}
        <button type="button" onClick={onClose} className="text-xs text-[#8B93A1] hover:text-white" aria-label="Close search by meaning">Close</button>
      </header>
      {state.status === "loading" ? <p className="px-3 py-3 text-xs text-[#8B93A1]">Comparing the first message of each trace…</p> : null}
      {state.status === "error" ? <p role="alert" className="px-3 py-3 text-xs text-[#FF8A8A]">{state.message}</p> : null}
      {state.status === "done" && !state.results.length ? <p className="px-3 py-3 text-xs text-[#8B93A1]">No trace in this time range is close in meaning. Try other words or a longer range.</p> : null}
      {state.status === "done" && state.results.length ? (
        <ol className="max-h-72 overflow-auto py-1">
          {state.results.map((hit) => (
            <li key={hit.runId}>
              <button type="button" onClick={() => onOpen(hit.runId)} className="flex w-full items-center gap-3 px-3 py-1.5 text-left text-xs hover:bg-[#1A1F27] focus-visible:bg-[#1A1F27] focus-visible:outline-none">
                <span className="w-10 shrink-0 font-mono text-[11px] text-[#C9CED6]" title="How close in meaning">{Math.round(hit.score * 100)}%</span>
                <span aria-hidden="true" className="h-1 w-16 shrink-0 bg-[#1F242C]"><span className="block h-1 bg-[#F4D44D]" style={{ width: `${Math.round(Math.max(0, hit.score) * 100)}%` }} /></span>
                <span className="min-w-0 flex-1 truncate text-[#E6E9EE]">{hit.input}</span>
                {hit.hasError ? <span className="shrink-0 font-mono text-[10px] text-[#FF8A8A]">failed</span> : null}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}
