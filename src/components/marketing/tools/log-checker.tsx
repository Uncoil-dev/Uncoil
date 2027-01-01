"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { analyzeLog, formatMs, type Severity } from "@/lib/tools/log-checker";
import { takePastedLog } from "@/lib/tools/pasted-log";
import { callCost, getModel, models, money } from "@/lib/tools/models";
import { DCaption, DStat, DStatGrid, DTableFrame, DTag, DTextArea, ToolPanel, dButton, dGhost, dTd, dTh, dLabel } from "./dark-widgets";
import { KeepRun } from "./keep-run";
import { sampleLog, sampleTrace } from "./samples";

const tone: Record<Severity, "strong" | "soft"> = { problem: "strong", warning: "soft", tip: "soft" };
const toneLabel: Record<Severity, string> = { problem: "Problem", warning: "Warning", tip: "Tip" };
const formatLabel = { "json-trace": "JSON trace", "json-lines": "JSON lines", messages: "Chat messages", "text-log": "Plain text log", empty: "Nothing read" } as const;

export function LogChecker() {
  // Opens with a log pasted on the homepage, once: coming back later starts empty.
  const [text, setText] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const pasted = takePastedLog();
      if (pasted) setText(pasted);
    });
    return () => window.clearTimeout(timer);
  }, []);
  const [modelId, setModelId] = useState("gpt-6.2-sol");
  const [fileNote, setFileNote] = useState("");
  const deferred = useDeferredValue(text);
  const analysis = useMemo(() => analyzeLog(deferred), [deferred]);
  const model = getModel(modelId) ?? models[0];
  const t = analysis.totals;
  const unclear = analysis.findings.some((f) => f.id === "mentioned-failure" || f.id === "unplaced-error");
  const hasInput = text.trim().length > 0;
  const maxDuration = Math.max(1, ...analysis.steps.map((s) => s.durationMs ?? 0));
  const cost = callCost(model, t.inputTokens, t.outputTokens);
  const wasteCost = callCost(model, t.wastedTokens * 0.8, t.wastedTokens * 0.2); // rough split: waste is mostly input

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 4_000_000) {
      setFileNote("That file is over 4 MB. Paste the part around the failure instead.");
      return;
    }
    try {
      setText(await file.text());
      setFileNote(`Loaded ${file.name}`);
    } catch {
      setFileNote("Could not read that file.");
    }
  }

  return (
    <ToolPanel label="Agent log checker">
    <div className="space-y-10">
      <div className="space-y-4">
        <DTextArea
          label="Paste your agent log or trace"
          value={text}
          onChange={setText}
          rows={14}
          placeholder={'JSON trace, JSON lines, a chat message list with tool calls, an OpenTelemetry export or a plain text log.\n\n[{"name": "search", "type": "tool", "duration_ms": 420}, …]'}
          hint="Read in your browser and gone when you close the tab. Nothing is sent unless you choose to keep the run."
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={dButton} onClick={() => setText(sampleTrace)}>Example: failing JSON trace</button>
          <button type="button" className={dButton} onClick={() => setText(sampleLog)}>Example: text log</button>
          <label className={`${dButton} inline-flex cursor-pointer items-center`}>
            Open a file
            <input type="file" accept=".json,.jsonl,.log,.txt,.ndjson,text/*,application/json" className="sr-only" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <button type="button" className={dGhost} onClick={() => { setText(""); setFileNote(""); }} disabled={!hasInput}>Clear</button>
          {fileNote ? <span className="text-xs text-[#eceae3]/65" role="status">{fileNote}</span> : null}
        </div>
      </div>

      {!hasInput ? (
        <p className="border-2 border-dashed border-[#eceae3]/35 p-6 text-sm leading-6 text-[#eceae3]/70">Paste a log above, or try an example. You will get the first failure, the slow steps, repeated calls and wasted tokens, each with something to try next.</p>
      ) : t.steps === 0 ? (
        <div role="status" className="border-2 border-[#eceae3]/35 p-6">
          <p className="font-medium">Nothing here looked like an agent step.</p>
          {analysis.notes.map((n) => <p key={n} className="mt-2 text-sm leading-6 text-[#eceae3]/70">{n}</p>)}
        </div>
      ) : (
        <>
          <DStatGrid label="Summary of the run">
            <DStat focus={t.errors > 0} label="Result" value={t.errors > 0 ? `${t.errors} failed` : unclear ? "Nothing clear" : "No failures"} note={`${t.steps} steps read as ${formatLabel[analysis.format].toLowerCase()}${t.llmCalls ? `, ${t.llmCalls} model calls, ${t.toolCalls} tool calls` : ""}`} />
            <DStat label="Total time" value={t.wallMs !== undefined ? formatMs(t.wallMs) : "Unknown"} note={t.wallMs === undefined ? "No timestamps or durations found" : undefined} />
            <DStat label={`Tokens${t.tokensEstimated ? " (partly estimated)" : ""}`} value={(t.inputTokens + t.outputTokens).toLocaleString("en-US")} note={t.inputTokens + t.outputTokens ? `${t.inputTokens.toLocaleString("en-US")} in, ${t.outputTokens.toLocaleString("en-US")} out, about ${money(cost)} on ${model.name}` : "No token counts found"} />
            <DStat label="Wasted tokens" value={t.wastedTokens.toLocaleString("en-US")} note={t.wastedTokens ? `Repeats and failed calls, about ${money(wasteCost)} on ${model.name}` : "No model tokens were lost to repeats or failed calls"} />
          </DStatGrid>

          <div>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <DCaption>What we found</DCaption>
              <label className={dLabel}>
                Price tokens as
                <select value={modelId} onChange={(e) => setModelId(e.target.value)} className="ml-2 min-h-11 border-2 border-[#eceae3]/35 bg-[#090909] px-2 font-mono text-xs normal-case text-[#eceae3]">
                  {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            </div>
            <ul className="mt-4 space-y-3">
              {analysis.findings.map((f) => (
                <li key={f.id} className="border-2 border-[#eceae3]/35 p-4 md:p-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <DTag tone={tone[f.severity]}>{toneLabel[f.severity]}</DTag>
                    <p className="font-medium">{f.title}</p>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-[#eceae3]/75">{f.detail}</p>
                  {f.fix ? <p className="mt-2 text-sm leading-6"><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#eceae3]/55">Try this </span>{f.fix}</p> : null}
                </li>
              ))}
            </ul>
            {analysis.notes.length ? (
              <ul className="mt-4 space-y-1 text-xs leading-5 text-[#eceae3]/65">{analysis.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            ) : null}
          </div>

          {deferred === sampleTrace || deferred === sampleLog ? null : <KeepRun key={deferred} analysis={analysis} />}

          <div>
            <DCaption>Step by step</DCaption>
            <div className="mt-4">
              <DTableFrame label="Steps in the run">
                <table className="w-full min-w-[720px] border-collapse">
                  <thead>
                    <tr>
                      <th className={dTh}>#</th>
                      <th className={dTh}>Step</th>
                      <th className={dTh}>Kind</th>
                      <th className={dTh}>Result</th>
                      <th className={dTh}>Time</th>
                      <th className={`${dTh} text-right`}>Tokens in / out</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.steps.slice(0, 300).map((s) => (
                      <tr key={s.index} className={s.status === "error" ? "bg-[#eceae3]/10" : ""}>
                        <td className={`${dTd} tabular-nums text-[#eceae3]/55`}>{s.index + 1}</td>
                        <td className={`${dTd} max-w-[260px] break-words`}>{s.name}{s.model ? <span className="block text-[11px] text-[#eceae3]/55">{s.model}</span> : null}</td>
                        <td className={`${dTd} text-[#eceae3]/65`}>{s.kind}</td>
                        <td className={`${dTd} max-w-[280px]`}>{s.status === "error" ? <><DTag tone="strong">Failed</DTag><span className="mt-1 block break-words text-[11px] leading-4 text-[#eceae3]/65">{s.error?.slice(0, 300)}</span></> : <span className="text-[#eceae3]/55">ok</span>}</td>
                        <td className={`${dTd} min-w-[150px]`}>
                          {s.durationMs !== undefined ? (
                            <>
                              <span className="tabular-nums">{formatMs(s.durationMs)}</span>
                              <span className="mt-1 block h-1.5 bg-[#eceae3]/15" aria-hidden="true"><span className="block h-full bg-[#eceae3]" style={{ width: `${Math.max(2, Math.round((s.durationMs / maxDuration) * 100))}%` }} /></span>
                            </>
                          ) : <span className="text-[#eceae3]/45">—</span>}
                        </td>
                        <td className={`${dTd} text-right tabular-nums`}>{s.inputTokens !== undefined || s.outputTokens !== undefined ? `${(s.inputTokens ?? 0).toLocaleString("en-US")} / ${(s.outputTokens ?? 0).toLocaleString("en-US")}${s.tokensEstimated ? " ~" : ""}` : <span className="text-[#eceae3]/45">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </DTableFrame>
              {analysis.steps.length > 300 ? <p className="mt-2 text-xs text-[#eceae3]/65">Showing the first 300 of {analysis.steps.length} steps. The findings above cover all of them.</p> : null}
            </div>
          </div>
        </>
      )}
    </div>
    </ToolPanel>
  );
}
