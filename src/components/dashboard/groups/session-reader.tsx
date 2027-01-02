"use client";

import { useMemo } from "react";
import { compactNumber, costNote, costText, formatDuration, formatTime, parseTime, previewText, relativeTime, runEndedFailed } from "../tracing/format";
import type { GroupView } from "./group-view";
import { PixelId } from "./pixel";
import { findUnhappySignals, type UnhappyResult, type UnhappySignal } from "@/lib/unhappy-user";
import { useCopy, useGroupDetail, type Run } from "./use-group-detail";

const PAGE_FONT = "font-[family-name:var(--font-geist-pixel-square)]";
const RED = "#C2362B";
const ghost = "h-8 border border-[#090909] bg-transparent px-2.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[#090909] hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#090909] disabled:opacity-40";

/** The run timeline: where each run sits in the session, to scale. Failed runs are red. */
export function Timeline({ runs }: { runs: (Omit<Run, "durationMs"> & { durationMs: number | string })[] }) {
  if (!runs.length) return null;
  const starts = runs.map((run) => parseTime(run.startedAt));
  // ClickHouse can serialize 64-bit integer durations as decimal strings.
  const durations = runs.map(({ durationMs }) => {
    const ms = Number(durationMs);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  });
  const t0 = Math.min(...starts);
  const t1 = Math.max(...starts.map((start, index) => start + durations[index]), t0 + 1);
  const span = t1 - t0;
  return (
    <div className="px-5 pb-4 pt-4">
      <div className="mb-1.5 flex justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-[#55534a]"><span>Timeline, to scale</span><span>{formatDuration(span)}</span></div>
      <div role="list" aria-label="Runs on a timeline" className="relative h-7 border-y border-[#090909]">
        {runs.map((run, index) => (
          <a key={run.runId} role="listitem" href={`#run-${run.runId}`} title={`${run.traceName || "run"} · ${formatTime(run.startedAt)} · ${formatDuration(durations[index])}${runEndedFailed(run) ? " · failed" : ""}`}
            aria-label={`Jump to run ${index + 1}${runEndedFailed(run) ? ", failed" : ""}`} className="absolute inset-y-0 min-w-[3px] hover:opacity-70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#090909]"
            style={{ left: `${((starts[index] - t0) / span) * 100}%`, width: `${Math.max(0.4, (durations[index] / span) * 100)}%`, background: runEndedFailed(run) ? RED : "#090909" }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-[#55534a]"><span>{formatTime(runs[0].startedAt)}</span><span>{formatTime(new Date(t1).toISOString())}</span></div>
    </div>
  );
}

const SIGNAL_TEXT: Record<UnhappySignal, string> = {
  wrong: "Said it was wrong",
  human: "Asked for a person",
  frustration: "Sounded frustrated",
  repeat: "Asked the same thing again",
  rephrase: "Rephrased the last ask",
};

/** The conversation as chat bubbles: the user on the right in black, the agent on the left on paper. Each turn shows its time, duration and cost, with a running total. */
export function Transcript({ runs, tracingBase, unhappy }: { runs: Run[]; tracingBase: string; unhappy: UnhappyResult }) {
  const signalsByIndex = new Map(unhappy.turns.map((turn) => [turn.index, turn.signals]));
  const totals = runs.reduce<number[]>((list, run) => [...list, (list[list.length - 1] ?? 0) + run.totalCostUsd], []);
  const unknown = runs.reduce<number[]>((list, run) => [...list, (list[list.length - 1] ?? 0) + (run.unknownCostSteps ?? 0)], []);
  return (
    <ol aria-label="Conversation" className="mx-5 mb-6 space-y-6">
      {runs.map((run, index) => {
        const prompt = previewText(run.inputPreview), answer = previewText(run.outputPreview);
        const failed = runEndedFailed(run);
        const signals = signalsByIndex.get(index) ?? [];
        return (
          <li key={run.runId} id={`run-${run.runId}`} className="scroll-mt-4" data-turn={index + 1}>
            <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.1em] text-[#55534a]">
              <span aria-hidden className="grid size-[17px] place-items-center border text-[8px] leading-none" style={failed ? { background: RED, borderColor: RED, color: "#eceae3" } : { borderColor: "#090909" }}>{index + 1}</span>
              <span>{formatTime(run.startedAt)}</span><span className="h-px flex-1 bg-[#090909]/20" /><span>{run.traceName || "run"}</span>
            </div>
            {prompt ? (
              <div className="flex justify-end">
                <p data-bubble="user" className="max-w-[85%] whitespace-pre-wrap break-words bg-[#090909] px-4 py-2.5 text-[14px] leading-6 text-[#eceae3]">{prompt}</p>
              </div>
            ) : null}
            <div className="mt-2 flex items-start gap-2">
              <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center bg-[#f4d44d] font-mono text-[10px] text-[#090909]">AI</span>
              <div className="min-w-0 max-w-[85%]">
                {answer ? <p data-bubble="agent" className="whitespace-pre-wrap break-words border border-[#090909] bg-[#f7f5ef] px-4 py-2.5 text-[14px] leading-6">{answer}</p>
                  : failed ? <p data-bubble="agent" className="border px-4 py-2.5 text-[13px]" style={{ borderColor: RED, color: RED }}>This run failed before it gave an answer.</p>
                  : <p data-bubble="agent" className="border border-dashed border-[#090909]/40 px-4 py-2.5 text-[13px] text-[#55534a]">No reply text was captured.</p>}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.06em] text-[#55534a]">
                  <span>{formatDuration(run.durationMs)}</span>
                  <span data-testid="turn-cost" title={costNote(run.unknownCostSteps)}>{costText(run.totalCostUsd, run.unknownCostSteps)}</span>
                  <span title={costNote(unknown[index]) ?? "Total cost so far"}>{costText(totals[index], unknown[index])} so far</span>
                  <span>{run.spanCount} steps</span>
                  {failed ? <span style={{ color: RED }}>{run.errorCount} {run.errorCount === 1 ? "error" : "errors"}</span> : null}
                  {run.modelId ? <span>{run.modelId}</span> : null}
                  {signals.map((signal) => <span key={signal} className="border px-1.5 py-px" style={{ borderColor: RED, color: RED }}>{SIGNAL_TEXT[signal]}</span>)}
                  <a href={`${tracingBase}?trace=${encodeURIComponent(run.runId)}&range=90d`} className="text-[#090909] underline underline-offset-2 hover:no-underline">Open trace</a>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** One session on cream paper: ticket header, to-scale timeline, then the conversation. */
export function SessionReader({ view, id }: { view: GroupView; id: string }) {
  const { projectId, basePath, clock } = view;
  const { detail, runs, error, retry, row, loaded, runRows } = useGroupDetail(projectId, "session", id, view.selectedRow);
  const { label: copyText, copy } = useCopy();
  const unhappy = useMemo(() => findUnhappySignals(runRows.map((run) => previewText(run.inputPreview))), [runRows]);
  const labels = unhappy.labels;
  const tracingBase = `${basePath}/tracing`;
  const encoded = encodeURIComponent(encodeURIComponent(id));
  return (
    <aside aria-label={`Session ${id}`} className="min-w-0 bg-[#ECEAE3] text-[#090909] lg:sticky lg:top-0 lg:h-svh lg:overflow-auto">
      <div className="flex flex-wrap items-start gap-2 border-b border-[#090909] px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#55534a]">Session transcript</div>
          <h2 className={`${PAGE_FONT} mt-1 break-all text-2xl leading-tight`} title={id}>{id}</h2>
          {labels.length ? (
            <ul aria-label="Session labels" className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em]">
              {labels.map((label) => <li key={label} className="border px-1.5 py-0.5" style={label === "Possible frustration" ? { borderColor: RED, color: RED } : { borderColor: "#090909" }}>{label}</li>)}
            </ul>
          ) : null}
        </div>
        <button type="button" className={ghost} onClick={() => copy("id", id)}>{copyText("id", "Copy id")}</button>
        <button type="button" className={ghost} onClick={() => copy("link", window.location.href)}>{copyText("link", "Copy link")}</button>
        <button type="button" className={ghost} onClick={view.selectIndex.bind(null, -1)} aria-label="Previous session">↑</button>
        <button type="button" className={ghost} onClick={view.selectIndex.bind(null, 1)} aria-label="Next session">↓</button>
        <button type="button" className={ghost} onClick={() => view.update({ id: "" }, false)} aria-label="Close transcript">×</button>
      </div>

      {error ? (
        <div role="alert" className="m-5 border p-4" style={{ borderColor: RED }}>
          <p style={{ color: RED }}>{error}</p>
          <button type="button" className="mt-2 bg-[#090909] px-3 py-1.5 font-mono text-[11px] uppercase text-[#eceae3]" onClick={retry}>Try again</button>
        </div>
      ) : null}
      {!loaded && !error ? <div className="p-6 text-[#55534a]" role="status">Loading…</div> : null}
      {loaded && !row ? (
        <div className="p-8 text-center">
          <p className={`${PAGE_FONT} text-xl`}>Nothing recorded</p>
          <p className="mt-1 text-[#55534a]">Nothing in the last 90 days. The id may be misspelled, or its data has expired.</p>
          <button type="button" className={`${ghost} mt-3`} onClick={() => view.update({ id: "" }, false)}>Back to the list</button>
        </div>
      ) : null}

      {row ? (
        <>
          <dl className="grid grid-cols-3 border-b border-[#090909] sm:grid-cols-6">
            {([
              ["Runs", compactNumber(row.runs), ""],
              ["Failed", row.failedRuns ? compactNumber(row.failedRuns) : "–", row.failedRuns ? RED : ""],
              ["Cost", costText(row.totalCostUsd, row.unknownCostSteps), ""],
              ["Tokens", compactNumber(row.inputTokens + row.outputTokens), ""],
              ["Length", row.spanSeconds ? formatDuration(row.spanSeconds * 1000) : "–", ""],
              ["Steps", compactNumber(row.spanCount), ""],
            ] as const).map(([label, value, color], index) => (
              <div key={label} className={`px-4 py-3 ${index % 3 ? "border-l border-[#090909]" : ""} ${index > 2 ? "border-t border-[#090909] sm:border-t-0" : ""} ${index === 3 ? "sm:border-l" : ""}`}>
                <dt className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#55534a]">{label}</dt>
                <dd className="mt-0.5 font-mono text-lg leading-6" style={color ? { color } : undefined}>{value}</dd>
              </div>
            ))}
          </dl>
          <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1 border-b border-[#090909] px-5 py-3 font-mono text-[11px]">
            <dt className="text-[#55534a]">First seen</dt><dd>{formatTime(row.firstSeenAt)}</dd>
            <dt className="text-[#55534a]">Last seen</dt><dd title={formatTime(row.lastSeenAt)}>{relativeTime(row.lastSeenAt, clock)}</dd>
            <dt className="text-[#55534a]">Environment</dt><dd>{row.environment || "–"}</dd>
            <dt className="text-[#55534a]">Top model</dt><dd>{row.topModel || "–"}</dd>
          </dl>
          <div className="flex flex-wrap gap-2 border-b border-[#090909] px-5 py-3">
            <a className={`${ghost} inline-flex items-center`} href={`${tracingBase}?sessionId=${encoded}&range=90d`}>Open all in Tracing</a>
            {row.failedRuns ? <a className={`${ghost} inline-flex items-center`} href={`${tracingBase}?sessionId=${encoded}&failedOnly=1&range=90d`}>Only failed runs</a> : null}
          </div>
          {detail?.siblings.length ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#090909] px-5 py-3">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#55534a]">Spoke with</span>
              {detail.siblings.map((item) => (
                <button key={item.id} type="button" onClick={() => view.open("user", item.id)} className="flex items-center gap-2 border border-[#090909] py-0.5 pl-0.5 pr-2.5 font-mono text-[11px] hover:bg-[#090909] hover:text-[#eceae3]">
                  <PixelId id={item.id} size={20} /><span className="max-w-[18ch] truncate">{item.id}</span><span className="text-[#55534a]">{item.runs} {item.runs === 1 ? "run" : "runs"}</span>
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}

      {row ? (
        <section aria-label="Conversation">
          <Timeline runs={runRows} />
          <h3 className="px-5 pb-3 font-mono text-[10px] uppercase tracking-[0.2em] text-[#55534a]">
            Conversation, oldest first{runs && runs.total > runRows.length ? ` · first ${runRows.length} of ${compactNumber(runs.total)}` : ""}
          </h3>
          {!runs ? <p className="px-5 pb-5 text-[#55534a]">Loading runs…</p> : null}
          {runs && !runRows.length ? <p className="px-5 pb-5 text-[#55534a]">No runs in the last 90 days.</p> : null}
          <Transcript runs={runRows} tracingBase={tracingBase} unhappy={unhappy} />
        </section>
      ) : null}
    </aside>
  );
}
